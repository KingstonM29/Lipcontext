import Foundation
import WebKit

// One number: millimetres between the eyes, measured with a card.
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
              [origin, origin.appendingPathComponent("calibrate.html")].contains(message.frameInfo.request.url),
              let data = message.body as? [String: Any], let kind = data["kind"] as? String
        else { replyHandler(nil, "Calibration is not available here."); return }
        switch kind {
        case "get": replyHandler(defaults.double(forKey: key), nil)
        case "set":
            guard let mm = data["eyeMm"] as? Double, (50...78).contains(mm)
            else { replyHandler(nil, "That measurement is out of range."); return }
            defaults.set(mm, forKey: key)
            replyHandler(true, nil)
        default: replyHandler(nil, "Unknown settings request.")
        }
    }
    static let checkScript = """
        const ask = (data) => webkit.messageHandlers.settings.postMessage(data);
        if (await ask({kind:"get"})) return "settings were not empty";
        try { await ask({kind:"set", eyeMm:200}); return "bad size was accepted" } catch {}
        await ask({kind:"set", eyeMm:62.5});
        return (await ask({kind:"get"})) === 62.5 ? "passed" : "size was not saved";
        """
}
