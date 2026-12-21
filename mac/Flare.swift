import Foundation
import WebKit

// One local Python worker. Only the live page can submit a bounded sequence of
// crops. The web view never chooses an executable, file or command line.
final class FlareBridge: NSObject, WKScriptMessageHandlerWithReply {
    private let origin: () -> URL?
    private let python: URL
    private let model: URL
    private let queue = DispatchQueue(label: "Lipcontext.FLARE")
    private var child: Process?
    private var input: FileHandle?
    private var output: FileHandle?
    private var busy = false
    private enum Failure: Error { case stopped }

    init(root: URL, origin: @escaping () -> URL?) {
        self.origin = origin
        self.python = root.appendingPathComponent("env/bin/python")
        self.model = root.appendingPathComponent("flare-large.pt")
    }

    private func stop() {
        if child?.isRunning == true { child?.terminate() }
        child = nil
        input = nil
        output = nil
    }

    private func start() throws {
        guard let script = Bundle.main.url(forResource: "flare", withExtension: "py") else {
            throw Failure.stopped
        }
        let process = Process()
        let request = Pipe(), reply = Pipe()
        process.executableURL = python
        process.arguments = ["-I", script.path, model.path]
        process.standardInput = request
        process.standardOutput = reply
        process.currentDirectoryURL = model.deletingLastPathComponent()
        try process.run()
        child = process
        input = request.fileHandleForWriting
        output = reply.fileHandleForReading
        _ = fcntl(request.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
    }

    private func exchange(_ line: String) throws -> String {
        if child?.isRunning != true { try start() }
        guard let input, let output, let child else { throw Failure.stopped }
        let timeout = DispatchWorkItem { if child.isRunning { child.terminate() } }
        DispatchQueue.global().asyncAfter(deadline: .now() + 45, execute: timeout)
        defer { timeout.cancel() }
        try input.write(contentsOf: Data((line + "\n").utf8))
        var bytes = Data()
        while bytes.count < 65536 {
            let part = output.availableData
            guard !part.isEmpty else { throw Failure.stopped }
            bytes.append(part)
            if bytes.last == 10 { return String(decoding: bytes, as: UTF8.self) }
        }
        throw Failure.stopped
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let origin = origin(), message.frameInfo.request.url == origin,
              let line = message.body as? String else { replyHandler(nil, "Unavailable"); return }
        if line == "available" {
            replyHandler(FileManager.default.isExecutableFile(atPath: python.path) &&
                         FileManager.default.fileExists(atPath: model.path), nil)
            return
        }
        if line == "preference" {
            replyHandler(!UserDefaults.standard.bool(forKey: "disableFlare"), nil)
            return
        }
        if line == "enable" || line == "disable" {
            UserDefaults.standard.set(line == "disable", forKey: "disableFlare")
            if line == "disable" { queue.async { self.stop() } }
            replyHandler(true, nil)
            return
        }
        guard !busy else { replyHandler(nil, "Busy"); return }
        if line != "ready" {
            guard line.utf8.count <= 5162668, let data = Data(base64Encoded: line),
                  data.count % 7744 == 0, (1...500).contains(data.count / 7744)
            else { replyHandler(nil, "Invalid frames"); return }
        }
        busy = true
        queue.async {
            let response = try? self.exchange(line)
            if response == nil { self.stop() }
            DispatchQueue.main.async {
                self.busy = false
                replyHandler(response, response == nil ? "FLARE unavailable" : nil)
            }
        }
    }
}
