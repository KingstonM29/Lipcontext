// Draws mac/AppIcon.icns and the menu bar images. Run: swift tools/icon.swift
import Cocoa

// Each entry is a point, or two control points and an end point.
func path(_ steps: [[CGFloat]]) -> CGPath {
    let path = CGMutablePath()
    for p in steps {
        if path.isEmpty { path.move(to: CGPoint(x: p[0], y: p[1])) }
        else if p.count == 2 { path.addLine(to: CGPoint(x: p[0], y: p[1])) }
        else { path.addCurve(to: CGPoint(x: p[4], y: p[5]), control1: CGPoint(x: p[0], y: p[1]), control2: CGPoint(x: p[2], y: p[3])) }
    }
    return path
}
// A face in profile, from the forehead to the neck.
let face = path([
    [620, 60], [614, 226, 560, 286, 556, 344], [553, 388, 520, 424, 482, 470],
    [464, 492, 466, 512, 490, 518], [514, 524, 532, 530, 532, 548],
    [532, 566, 508, 572, 506, 592], [504, 612, 528, 614, 540, 626],
    [528, 638, 506, 642, 508, 664], [510, 684, 534, 688, 534, 708],
    [534, 730, 522, 746, 534, 770], [550, 800, 606, 800, 664, 786],
    [676, 826, 712, 872, 790, 900],
])
// One finger raised to the lips, with the others curled beside it.
let finger: [[CGFloat]] = [[448, 960], [448, 586], [448, 530, 368, 530, 368, 586]]
let hand = path(finger + [[368, 752], [368, 700], [368, 652, 300, 652, 300, 704], [300, 752], [300, 704],
                          [300, 660, 232, 664, 232, 716], [232, 960]])
let solidHand = path(finger + [[368, 690], [280, 690], [236, 690, 210, 716, 210, 760], [210, 960]])

func draw(_ size: Int) -> Data {
    let c = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                      space: CGColorSpace(name: CGColorSpace.sRGB)!,
                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    let white = CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1), black = CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 1)
    c.scaleBy(x: CGFloat(size) / 1024, y: CGFloat(size) / 1024)
    c.translateBy(x: 0, y: 1024)
    c.scaleBy(x: 1, y: -1)
    c.addPath(CGPath(roundedRect: CGRect(x: 100, y: 100, width: 824, height: 824), cornerWidth: 186, cornerHeight: 186, transform: nil))
    // macOS darkens white tiles in its dark icon style, which would hide the lines.
    c.setFillColor(black)
    c.fillPath()
    let small = size <= 64 // Thin lines blur at this size, so use fewer and thicker ones.
    let circle = CGRect(x: 177, y: 177, width: 670, height: 670)
    c.setStrokeColor(white)
    c.setLineWidth(small ? 46 : 30)
    c.strokeEllipse(in: circle)
    c.addEllipse(in: circle)
    c.clip()
    c.translateBy(x: 0, y: -44)
    c.setLineCap(.round)
    c.setLineJoin(.round)
    c.addPath(face)
    c.strokePath()
    c.setFillColor(white)
    c.addPath(small ? solidHand : hand)
    if small { c.fillPath() } else { c.strokePath() }
    return NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!
}

// 18 points at 2x. A filled circle when the camera is on, an outline when it is off.
func menu(on: Bool) -> Data {
    let c = CGContext(data: nil, width: 36, height: 36, bitsPerComponent: 8, bytesPerRow: 0,
                      space: CGColorSpace(name: CGColorSpace.sRGB)!,
                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    let black = CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 1)
    c.translateBy(x: 0, y: 36)
    c.scaleBy(x: 36.0 / 720, y: -36.0 / 720)
    c.translateBy(x: -152, y: -152)
    let circle = CGRect(x: 187, y: 187, width: 650, height: 650)
    c.setFillColor(black)
    c.setStrokeColor(black)
    c.setLineWidth(50)
    if on { c.fillEllipse(in: circle) }
    c.strokeEllipse(in: circle)
    c.addEllipse(in: circle)
    c.clip()
    c.translateBy(x: 0, y: -44)
    if on { c.setBlendMode(.clear) }
    c.setLineCap(.round)
    c.setLineJoin(.round)
    c.addPath(face)
    c.strokePath()
    c.addPath(solidHand)
    c.fillPath()
    return NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!
}
try menu(on: true).write(to: URL(fileURLWithPath: "mac/MenuOn.png"))
try menu(on: false).write(to: URL(fileURLWithPath: "mac/MenuOff.png"))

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
