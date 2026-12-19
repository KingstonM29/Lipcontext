// Draws mac/AppIcon.icns. Run: swift tools/icon.swift
import Cocoa

func color(_ hex: Int) -> CGColor {
    CGColor(srgbRed: CGFloat(hex >> 16) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1)
}
// The same colors as the guides in live.css.
let eyes = color(0xc9a7ff), width = color(0x6fcbff), height = color(0xffc857),
    face = color(0xff9580), lips = color(0x63f0a8)

func draw(_ size: Int) -> Data {
    let c = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                      space: CGColorSpace(name: CGColorSpace.sRGB)!,
                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    c.scaleBy(x: CGFloat(size) / 1024, y: CGFloat(size) / 1024)
    c.translateBy(x: 0, y: 1024)
    c.scaleBy(x: 1, y: -1)
    c.addPath(CGPath(roundedRect: CGRect(x: 100, y: 100, width: 824, height: 824), cornerWidth: 186, cornerHeight: 186, transform: nil))
    c.setFillColor(color(0xffffff))
    c.fillPath()
    c.setFillColor(color(0x000000))
    c.fillEllipse(in: CGRect(x: 162, y: 162, width: 700, height: 700))
    c.setLineCap(.round)
    func line(_ a: (CGFloat, CGFloat), _ b: (CGFloat, CGFloat), _ color: CGColor, _ w: CGFloat, dash: [CGFloat] = []) {
        c.setStrokeColor(color)
        c.setLineWidth(w)
        c.setLineDash(phase: 0, lengths: dash)
        c.move(to: CGPoint(x: a.0, y: a.1))
        c.addLine(to: CGPoint(x: b.0, y: b.1))
        c.strokePath()
        c.setLineDash(phase: 0, lengths: [])
    }
    func dot(_ x: CGFloat, _ y: CGFloat, _ color: CGColor, _ r: CGFloat) {
        c.setFillColor(color)
        c.fillEllipse(in: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r))
    }
    let small = size <= 64 // Keep only the lines that survive at this size.
    if !small {
        for x in [CGFloat(256), 768] { line((512, 412), (x, 412), eyes, 12, dash: [26, 26]) }
        line((512, 232), (512, 520), eyes, 12, dash: [26, 26])
        for s in [CGFloat(-1), 1] {
            line((512 + s * 296, 530), (512 + s * 226, 530), face, 16)
            dot(512 + s * 296, 530, face, 17)
        }
        line((512, 542), (512, 606), height, 18)
        dot(512, 800, face, 17)
    }
    for x in [CGFloat(392), 632] { dot(x, 412, eyes, small ? 50 : 32) }
    let mouth = CGMutablePath()
    mouth.move(to: CGPoint(x: 342, y: 672))
    mouth.addCurve(to: CGPoint(x: 512, y: 622), control1: CGPoint(x: 400, y: 632), control2: CGPoint(x: 466, y: 590))
    mouth.addCurve(to: CGPoint(x: 682, y: 672), control1: CGPoint(x: 558, y: 590), control2: CGPoint(x: 624, y: 632))
    mouth.addCurve(to: CGPoint(x: 342, y: 672), control1: CGPoint(x: 610, y: 786), control2: CGPoint(x: 414, y: 786))
    c.addPath(mouth)
    c.setStrokeColor(lips)
    c.setLineWidth(small ? 46 : 24)
    c.setLineJoin(.round)
    c.strokePath()
    if !small {
        line((342, 672), (682, 672), width, 16)
        for x in [CGFloat(342), 682] { dot(x, 672, width, 21) }
    }
    return NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!
}

let set = FileManager.default.temporaryDirectory.appendingPathComponent("Lipcontext.iconset")
try? FileManager.default.removeItem(at: set)
try FileManager.default.createDirectory(at: set, withIntermediateDirectories: true)
for points in [16, 32, 128, 256, 512] {
    try draw(points).write(to: set.appendingPathComponent("icon_\(points)x\(points).png"))
    try draw(points * 2).write(to: set.appendingPathComponent("icon_\(points)x\(points)@2x.png"))
}
let tool = try Process.run(URL(fileURLWithPath: "/usr/bin/iconutil"), arguments: ["-c", "icns", set.path, "-o", "mac/AppIcon.icns"])
tool.waitUntilExit()
try FileManager.default.removeItem(at: set)
exit(tool.terminationStatus)
