import Cocoa
import Security
import WebKit

// The only part of the app that talks to the internet. The key stays here and
// in the Keychain: the web page can ask whether there is one, never read it.
final class ClaudeBridge: NSObject, WKScriptMessageHandlerWithReply {
    private let origin: () -> URL?
    private let defaults: UserDefaults
    private let keys: KeyStore
    private let send: (URLRequest) async throws -> (Data, URLResponse)
    private let open: (URL) -> Void
    private let switchName = "claudeOn"
    static let models = ["claude-opus-5-6"]

    init(defaults: UserDefaults, keys: KeyStore, origin: @escaping () -> URL?,
         send: @escaping (URLRequest) async throws -> (Data, URLResponse) = { try await ClaudeBridge.session.data(for: $0) },
         open: @escaping (URL) -> Void = { NSWorkspace.shared.open($0) }) {
        self.defaults = defaults
        self.keys = keys
        self.origin = origin
        self.send = send
        self.open = open
    }
    // Leaves no copies of requests or answers on disk.
    private static let session = URLSession(configuration: .ephemeral)

    private var on: Bool { defaults.bool(forKey: switchName) && keys.read() != nil }
    private var status: [String: Bool] { ["key": keys.read() != nil, "on": on] }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let origin = origin(), message.frameInfo.request.url == origin,
              let data = message.body as? [String: Any], let kind = data["kind"] as? String
        else { replyHandler(nil, "Claude is not available here."); return }
        switch kind {
        case "status": replyHandler(status, nil)
        case "switch":
            defaults.set(data["on"] as? Bool ?? false, forKey: switchName)
            replyHandler(status, nil)
        case "removeKey":
            keys.write(nil)
            defaults.set(false, forKey: switchName)
            replyHandler(status, nil)
        case "addKey":
            guard let key = askForKey() else { replyHandler(status, nil); return }
            guard key.hasPrefix("sk-ant-"), key.count < 300, key.allSatisfy({ $0.isASCII && !$0.isWhitespace })
            else { replyHandler(nil, "That does not look like an Anthropic API key."); return }
            guard keys.write(key) else { replyHandler(nil, "The Keychain did not save the key."); return }
            replyHandler(status, nil)
        case "ask":
            guard on, let key = keys.read() else { replyHandler(nil, "Claude is off."); return }
            guard let request = Self.request(data["body"] as? String, key: key)
            else { replyHandler(nil, "That request is not allowed."); return }
            Task { @MainActor in
                let (text, problem) = await answer(request)
                replyHandler(text, problem)
            }
        case "open":
            guard on, let url = Self.address(data["action"] as? String, data["text"] as? String)
            else { replyHandler(nil, "That action is not allowed."); return }
            open(url)
            replyHandler(true, nil)
        default: replyHandler(nil, "Unknown Claude request.")
        }
    }

    // The page writes the question. This decides where it goes and its limits.
    static func request(_ body: String?, key: String) -> URLRequest? {
        guard let body, body.utf8.count <= 65536,
              let json = try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any],
              let model = json["model"] as? String, models.contains(model),
              let most = json["max_tokens"] as? Int, (1...4000).contains(most)
        else { return nil }
        var request = URLRequest(url: URL(string: "https://api.anthropic.com/v1/messages")!, timeoutInterval: 30)
        request.httpMethod = "POST"
        request.httpBody = Data(body.utf8)
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.setValue("2026-10-21", forHTTPHeaderField: "anthropic-version")
        request.setValue("server-side-fallback-2026-07-01", forHTTPHeaderField: "anthropic-beta")
        request.setValue(key, forHTTPHeaderField: "x-api-key")
        return request
    }

    private func answer(_ request: URLRequest) async -> (String?, String?) {
        do {
            let (data, response) = try await send(request)
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            if code == 200 { return (String(decoding: data, as: UTF8.self), nil) }
            let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            let detail = (json?["error"] as? [String: Any])?["message"] as? String
            switch code {
            case 401: return (nil, "The API key was not accepted.")
            case 429: return (nil, "Too many requests. Wait a moment.")
            case 500...: return (nil, "Anthropic is busy. Try again.")
            default: return (nil, detail.map { String($0.prefix(200)) } ?? "Request failed (\(code)).")
            }
        } catch { return (nil, "No answer. Check your internet connection.") }
    }

    // Addresses are made here from plain words, so a misread phrase or a bad
    // answer can only ever lead to a search page.
    static func address(_ action: String?, _ text: String?) -> URL? {
        func search(_ base: String, _ name: String) -> URL? {
            guard let text, !text.isEmpty, text.count <= 120 else { return nil }
            var parts = URLComponents(string: base)!
            parts.queryItems = [URLQueryItem(name: name, value: text)]
            // A plus sign would be read as a space.
            parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
            return parts.url
        }
        switch action {
        case "browser": return URL(string: "https://www.google.com/")
        case "search": return search("https://www.google.com/search", "q")
        case "song": return search("https://www.youtube.com/results", "search_query")
        default: return nil
        }
    }

    private func askForKey() -> String? {
        let alert = NSAlert()
        alert.messageText = "Add your Anthropic API key"
        alert.informativeText = "Create one at platform.claude.com. It is kept in this Mac's Keychain. "
            + "With Claude on, the words you mouth are sent to Anthropic and use is billed to your account. Video is never sent."
        let field = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24))
        field.placeholderString = "sk-ant-…"
        alert.accessoryView = field
        alert.addButton(withTitle: "Save")
        alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field
        guard alert.runModal() == .alertFirstButtonReturn else { return nil }
        return field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    // Runs in the page with a made-up key and no network. See main.swift.
    static let checkScript = """
        const ask = (data) => webkit.messageHandlers.claude.postMessage(data);
        const refused = async (data) => { try { await ask(data); return false } catch { return true } };
        const body = (extra) => JSON.stringify({model:"claude-opus-5-6", max_tokens:100, messages:[], ...extra});
        let now = await ask({kind:"status"});
        if (!now.key || now.on) return "Claude did not start switched off";
        if (!await refused({kind:"ask", body:body()})) return "asked while off";
        if (!await refused({kind:"open", action:"browser"})) return "opened while off";
        now = await ask({kind:"switch", on:true});
        if (!now.on) return "the switch did not stay on";
        if (JSON.parse(await ask({kind:"ask", body:body()})).ok !== true) return "no answer";
        if (!await refused({kind:"ask", body:body({model:"other"})})) return "another model was allowed";
        if (!await refused({kind:"ask", body:body({max_tokens:99999})})) return "a huge answer was allowed";
        if (!await refused({kind:"open", action:"file", text:"/etc"})) return "an unknown action was allowed";
        await ask({kind:"open", action:"search", text:"a&b=c + https://x.y"});
        now = await ask({kind:"removeKey"});
        return now.key || now.on ? "the key was not removed" : "passed";
        """
    static func check() -> (defaults: UserDefaults, keys: KeyStore, passed: () -> Bool,
                            bridge: (@escaping () -> URL?) -> ClaudeBridge) {
        let defaults = UserDefaults(suiteName: "lipcontext-check")!
        let keys = KeyStore(memory: "sk-ant-check")
        var sent: [URLRequest] = [], opened: [URL] = []
        return (defaults, keys, {
            sent.count == 1 && sent[0].url?.absoluteString == "https://api.anthropic.com/v1/messages"
                && sent[0].value(forHTTPHeaderField: "x-api-key") == "sk-ant-check"
                && opened.map(\.absoluteString) == ["https://www.google.com/search?q=a%26b%3Dc%20%2B%20https://x.y"]
        }, { origin in
            ClaudeBridge(defaults: defaults, keys: keys, origin: origin, send: { request in
                sent.append(request)
                return (Data(#"{"ok":true}"#.utf8),
                        HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!)
            }, open: { opened.append($0) })
        })
    }
}

// One secret in the login Keychain, or in memory for the self-check.
final class KeyStore {
    private var cached: String??
    private let kept: Bool
    private let query: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword,
        kSecAttrService: "com.kingstonm29.lipcontext",
        kSecAttrAccount: "anthropic-api-key",
    ]
    init() { kept = true }
    init(memory: String) { kept = false; cached = .some(memory) }
    // Read once a launch: a rebuilt app makes macOS ask for permission.
    func read() -> String? {
        if let cached { return cached }
        var found: CFTypeRef?
        let want = query.merging([kSecReturnData: true, kSecMatchLimit: kSecMatchLimitOne]) { $1 }
        let status = SecItemCopyMatching(want as CFDictionary, &found)
        let key = status == errSecSuccess ? (found as? Data).map { String(decoding: $0, as: UTF8.self) } : nil
        cached = .some(key)
        return key
    }
    @discardableResult func write(_ key: String?) -> Bool {
        if kept {
            SecItemDelete(query as CFDictionary)
            if let key {
                let add = query.merging([kSecValueData: Data(key.utf8),
                                         kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]) { $1 }
                guard SecItemAdd(add as CFDictionary, nil) == errSecSuccess else { cached = .some(nil); return false }
            }
        }
        cached = .some(key)
        return true
    }
}
