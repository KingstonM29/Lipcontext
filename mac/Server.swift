import Foundation
import Network

// A read-only loopback origin for WebKit workers and camera access.
// There is no HTTP endpoint for activating dictation or inserting text.
final class LocalAssets {
    let root: URL
    let listener: NWListener
    let queue = DispatchQueue(label: "Lipcontext.assets")
    init(root: URL) throws {
        self.root = root
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
        listener = try NWListener(using: params)
    }
    func start(_ ready: @escaping (URL?) -> Void) {
        listener.stateUpdateHandler = { [weak self] state in
            switch state {
            case .ready:
                guard let port = self?.listener.port else { return }
                DispatchQueue.main.async { ready(URL(string: "http://127.0.0.1:\(port)/")) }
            case .failed:
                DispatchQueue.main.async { ready(nil) }
            default: break
            }
        }
        listener.newConnectionHandler = { [weak self] c in
            guard let self else { return }
            c.start(queue: queue)
            queue.asyncAfter(deadline: .now() + 30) { c.cancel() }
            read(c, Data())
        }
        listener.start(queue: queue)
    }
    func read(_ c: NWConnection, _ buffer: Data) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] bytes, _, done, error in
            guard let self, let bytes, error == nil else { c.cancel(); return }
            let request = buffer + bytes
            guard request.count <= 16384 else { c.cancel(); return }
            let header = String(decoding: request, as: UTF8.self)
            guard header.contains("\r\n\r\n") else {
                if done { c.cancel() } else { read(c,request) }
                return
            }
            let fields = header.components(separatedBy: "\r\n")
            let line = fields[0].split(separator:" ")
            guard let port = listener.port, line.count == 3,
                  line[0] == "GET" || line[0] == "HEAD",
                  fields.contains(where: { $0.lowercased() == "host: 127.0.0.1:\(port)" })
            else { c.cancel(); return }
            let path = String(line[1].prefix { $0 != "?" })
            let types = ["js":"text/javascript", "mjs":"text/javascript", "html":"text/html",
                         "css":"text/css", "json":"application/json", "wasm":"application/wasm",
                         "task":"application/octet-stream", "onnx":"application/octet-stream",
                         "bin":"application/octet-stream"]
            let file = root.appendingPathComponent(path == "/" ? "index.html" : String(path.dropFirst()))
            let type = types[file.pathExtension]
            let valid = path.hasPrefix("/") && !path.contains("..") && type != nil &&
                file.resolvingSymlinksInPath().path.hasPrefix(root.resolvingSymlinksInPath().path + "/")
            let body = valid ? try? Data(contentsOf: file, options:.mappedIfSafe) : nil
            let headers = ["HTTP/1.1 " + (body == nil ? "404 Not Found" : "200 OK"),
                           "Content-Type: " + (type ?? "text/plain"),
                           "Content-Length: \(body?.count ?? 0)",
                           "Cross-Origin-Resource-Policy: same-origin",
                           // Lets the models use more than one processor core.
                           "Cross-Origin-Opener-Policy: same-origin",
                           "Cross-Origin-Embedder-Policy: require-corp",
                           "X-Frame-Options: DENY", "Connection: close", "", ""]
            c.send(content: Data(headers.joined(separator:"\r\n").utf8), isComplete: false,
                   completion:.contentProcessed { error in
                guard error == nil, let body, line[0] == "GET" else { c.cancel(); return }
                c.send(content:body, completion:.contentProcessed { _ in c.cancel() })
            })
        }
    }
}
