import Foundation
import WebKit

// Practice recordings stay in one folder that only this user can read. The
// page supplies a clip, never a path. The local web server cannot reach them.
final class PracticeStore {
    struct Failure: LocalizedError {
        let errorDescription: String?
        init(_ message: String) { errorDescription = message }
    }
    let root: URL
    init(root: URL) { self.root = root }
    static func standard() -> PracticeStore {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return PracticeStore(root: support.appendingPathComponent("Lipcontext/practice"))
    }

    func save(_ clip: [String: Any], pixels: Data) throws {
        guard let id = clip["id"] as? String,
              id.range(of: "^p[0-9]{3}-[0-9]{13}$", options: .regularExpression) != nil,
              let text = clip["text"] as? String, !text.isEmpty, text.utf16.count <= 200,
              let group = clip["group"] as? String, ["tune", "test"].contains(group),
              let times = clip["times"] as? [Double],
              let recorded = clip["recorded"] as? String, recorded.utf16.count <= 40,
              let fps = clip["fps"] as? Double
        else { throw Failure("This recording is missing details.") }
        guard (10...500).contains(times.count), pixels.count == times.count * 88 * 88
        else { throw Failure("This recording is incomplete.") }
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true,
                                                attributes: [.posixPermissions: 0o700])
        let meta = try JSONSerialization.data(withJSONObject: [
            "id": id, "text": text, "group": group, "times": times, "recorded": recorded, "fps": fps,
        ], options: [.sortedKeys])
        // The JSON file marks a clip as complete, so it goes last.
        let video = root.appendingPathComponent(id + ".bin")
        try pixels.write(to: video, options: .atomic)
        do { try meta.write(to: root.appendingPathComponent(id + ".json"), options: .atomic) }
        catch { try? FileManager.default.removeItem(at: video); throw error }
    }

    func list() throws -> [[String: String]] {
        guard FileManager.default.fileExists(atPath: root.path) else { return [] }
        return try FileManager.default.contentsOfDirectory(atPath: root.path)
            .filter { $0.hasSuffix(".json") }.sorted()
            .map { ["id": String($0.dropLast(5))] }
    }

    func deleteAll() throws {
        guard FileManager.default.fileExists(atPath: root.path) else { return }
        try FileManager.default.removeItem(at: root)
    }

    static func temporary() -> PracticeStore {
        PracticeStore(root: FileManager.default.temporaryDirectory.appendingPathComponent("Lipcontext-" + UUID().uuidString))
    }
    static let blockedScript = """
        try { await webkit.messageHandlers.practice.postMessage({kind:"list"}); return "allowed" }
        catch { return "blocked" }
        """
    static let pageScript = """
        const ask = (data) => webkit.messageHandlers.practice.postMessage(data);
        const clip = {id:"p001-1766100000000", text:"Hello", group:"tune", fps:30, recorded:"now",
                      times:Array.from({length:10}, (_, i) => i * 33)};
        if ((await ask({kind:"list"})).length) return "folder was not empty";
        await ask({kind:"save", clip, pixels:btoa("a".repeat(10 * 7744))});
        const saved = await ask({kind:"list"});
        if (saved.length !== 1 || saved[0].id !== clip.id) return "clip was not listed";
        try { await ask({kind:"save", clip, pixels:btoa("short")}); return "short clip was accepted" }
        catch (e) { if (!e.message.includes("incomplete")) return "unclear error: " + e.message }
        await ask({kind:"deleteAll"});
        return (await ask({kind:"list"})).length ? "clips were not deleted" : "passed";
        """

    // Runs in a temporary folder and never opens real recordings.
    static func check() -> Bool {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: base) }
        let store = PracticeStore(root: base.appendingPathComponent("practice"))
        let id = "p001-1766100000000"
        let clip: [String: Any] = ["id": id, "text": "Hello", "group": "tune", "fps": 30.0,
                                   "recorded": "2026-12-18T00:00:00Z", "times": (0..<10).map { Double($0 * 40) }]
        let pixels = Data(count: 10 * 88 * 88)
        var unsafe = clip
        unsafe["id"] = "../p001-1766100000000"
        func refuses(_ clip: [String: Any], _ pixels: Data) -> Bool {
            do { try store.save(clip, pixels: pixels); return false } catch { return true }
        }
        do {
            guard try store.list().isEmpty, refuses(unsafe, pixels), refuses(clip, pixels.dropLast()),
                  try store.list().isEmpty else { return false }
            try store.save(clip, pixels: pixels)
            let saved = try Data(contentsOf: store.root.appendingPathComponent(id + ".bin"))
            guard try store.list() == [["id": id]], saved == pixels else { return false }
            try store.deleteAll()
            return try store.list().isEmpty
        } catch { return false }
    }
}

// Replies to the Practice page only. Other pages cannot list or save clips.
final class PracticeBridge: NSObject, WKScriptMessageHandlerWithReply {
    private let store: PracticeStore
    private let origin: () -> URL?
    init(store: PracticeStore, origin: @escaping () -> URL?) {
        self.store = store
        self.origin = origin
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let origin = origin(),
              message.frameInfo.request.url == origin.appendingPathComponent("practice.html"),
              let data = message.body as? [String: Any], let kind = data["kind"] as? String
        else { replyHandler(nil, "Practice is not available here."); return }
        do {
            switch kind {
            case "list": replyHandler(try store.list(), nil)
            case "save":
                guard let clip = data["clip"] as? [String: Any], let encoded = data["pixels"] as? String,
                      let pixels = Data(base64Encoded: encoded)
                else { throw PracticeStore.Failure("This recording is missing details.") }
                try store.save(clip, pixels: pixels)
                replyHandler(true, nil)
            case "deleteAll":
                try store.deleteAll()
                replyHandler(true, nil)
            default: replyHandler(nil, "Unknown practice request.")
            }
        } catch { replyHandler(nil, error.localizedDescription) }
    }
}
