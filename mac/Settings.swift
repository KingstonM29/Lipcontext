import Foundation
import WebKit

// Local calibration, personal word examples and saved phrases.
final class SettingsBridge: NSObject, WKScriptMessageHandlerWithReply {
    private let origin: () -> URL?
    private let defaults: UserDefaults
    private let key = "eyeMm"
    init(defaults: UserDefaults, origin: @escaping () -> URL?) {
        self.defaults = defaults
        self.origin = origin
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let origin = origin(),
              [origin, origin.appendingPathComponent("calibrate.html"),
               origin.appendingPathComponent("phrases.html")].contains(message.frameInfo.request.url),
              let data = message.body as? [String: Any], let kind = data["kind"] as? String
        else { replyHandler(nil, "Calibration is not available here."); return }
        switch kind {
        case "get": replyHandler(defaults.double(forKey: key), nil)
        case "set":
            guard let mm = data["eyeMm"] as? Double, (50...78).contains(mm)
            else { replyHandler(nil, "That measurement is out of range."); return }
            defaults.set(mm, forKey: key)
            replyHandler(true, nil)
        case "readProfile", "writeProfile":
            guard message.frameInfo.request.url == origin,
                  let name = data["name"] as? String, ["calibration", "learning", "signs"].contains(name)
            else { replyHandler(nil, "Unknown profile."); return }
            if kind == "readProfile" {
                replyHandler(defaults.string(forKey: name) ?? "", nil)
                return
            }
            guard let value = data["value"] as? String,
                  value.utf8.count <= (name == "learning" ? 512000 : 4096)
            else { replyHandler(nil, "Profile too large."); return }
            if value.isEmpty { defaults.removeObject(forKey: name) }
            else { defaults.set(value, forKey: name) }
            replyHandler(true, nil)
        case "getPhrases": replyHandler(defaults.stringArray(forKey: "phrases") ?? [], nil)
        case "setPhrases":
            guard let list = data["phrases"] as? [String], list.count <= 200,
                  list.allSatisfy({ !$0.isEmpty && $0.utf16.count <= 120 })
            else { replyHandler(nil, "That list is too long."); return }
            defaults.set(list, forKey: "phrases")
            replyHandler(true, nil)
        default: replyHandler(nil, "Unknown settings request.")
        }
    }
    static let checkScript = """
        const ask = (data) => webkit.messageHandlers.settings.postMessage(data);
        if (await ask({kind:"get"})) return "settings were not empty";
        try { await ask({kind:"set", eyeMm:200}); return "bad size was accepted" } catch {}
        await ask({kind:"set", eyeMm:62.5});
        if ((await ask({kind:"get"})) !== 62.5) return "size was not saved";
        for (const name of ["learning", "calibration", "signs"]) {
            await ask({kind:"writeProfile", name, value:"{}"});
            if (await ask({kind:"readProfile", name}) !== "{}") return "profile missing";
            await ask({kind:"writeProfile", name, value:""});
            if (await ask({kind:"readProfile", name})) return "profile not cleared";
        }
        try { await ask({kind:"writeProfile", name:"eyeMm", value:"bad"}); return "unknown profile accepted" } catch {}
        if ((await ask({kind:"getPhrases"})).length) return "phrases were not empty";
        try { await ask({kind:"setPhrases", phrases:["a".repeat(121)]}); return "long phrase was accepted" } catch {}
        await ask({kind:"setPhrases", phrases:["Call me!"]});
        return (await ask({kind:"getPhrases"}))[0] === "Call me!" ? "passed" : "phrases were not saved";
        """
}
