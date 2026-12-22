// Draws mac/AppIcon.icns and the menu bar images. Run: swift tools/icon.swift
import Cocoa

// Lips drawn as the net of points a face tracker follows. Positions run from
// -1 to 1 across the mouth. Heights are measured from the line between the lips.
func upper(_ x: CGFloat) -> CGFloat { -190 * pow(1 - x * x, 1.15) * (1 - 0.24 * exp(-pow(x / 0.17, 2))) }
func lower(_ x: CGFloat) -> CGFloat { 195 * pow(1 - x * x, 0.72) }
func parting(_ x: CGFloat) -> CGFloat { 6 * exp(-pow(x / 0.16, 2)) - 4 * exp(-pow((abs(x) - 0.36) / 0.2, 2)) }
func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: 512 + x * 305, y: 508 + y) }

// Points along the outer edge of one lip, from corner to corner.
func edge(_ lip: (CGFloat) -> CGFloat, _ count: Int) -> [CGPoint] {
    (0...count).map { i in
        let x = -1 + 2 * CGFloat(i) / CGFloat(count)
        return point(x, i == 0 || i == count ? 0 : lip(x))
    }
}
func line(_ c: CGContext, _ points: [CGPoint], _ width: CGFloat) {
    c.setLineWidth(width)
    c.addLines(between: points)
    c.strokePath()
}
func dots(_ c: CGContext, _ points: [CGPoint], _ radius: CGFloat) {
    for p in points { c.fillEllipse(in: CGRect(x: p.x - radius, y: p.y - radius, width: 2 * radius, height: 2 * radius)) }
}
func net(_ c: CGContext, white: CGColor, gray: CGColor) {
    let count = 8
    for (lip, side) in [(upper, -1), (lower, 1)] as [((CGFloat) -> CGFloat, CGFloat)] {
        let outer = edge(lip, count)
        let inner = [point(-1, 0)] + (0..<count).map { i in
            let x = -1 + 2 * (CGFloat(i) + 0.5) / CGFloat(count)
            return point(x * 0.94, side * 20 + parting(x))
        } + [point(1, 0)]
        c.setStrokeColor(gray)
        for i in 1..<count {
            line(c, [outer[i], inner[i]], 9)
            line(c, [outer[i], inner[i + 1]], 9)
        }
        c.setStrokeColor(white)
        line(c, outer, 17)
        line(c, inner, 12)
        dots(c, outer, 19)
    }
}

func canvas(_ size: Int) -> CGContext {
    let c = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                      space: CGColorSpace(name: CGColorSpace.sRGB)!,
                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    c.setLineCap(.round)
    c.setLineJoin(.round)
    return c
}
func shade(_ value: CGFloat) -> CGColor { CGColor(srgbRed: value, green: value, blue: value, alpha: 1) }

func draw(_ size: Int) -> Data {
    let c = canvas(size)
    c.scaleBy(x: CGFloat(size) / 1024, y: CGFloat(size) / 1024)
    c.translateBy(x: 0, y: 1024)
    c.scaleBy(x: 1, y: -1)
    c.saveGState()
    c.addPath(CGPath(roundedRect: CGRect(x: 100, y: 100, width: 824, height: 824), cornerWidth: 186, cornerHeight: 186, transform: nil))
    c.clip()
    // macOS darkens white tiles in its dark icon style, which would hide the lines.
    let tile = CGGradient(colorsSpace: c.colorSpace, colors: [shade(0.17), shade(0.03)] as CFArray, locations: nil)!
    c.drawLinearGradient(tile, start: CGPoint(x: 0, y: 100), end: CGPoint(x: 0, y: 924), options: [])
    c.restoreGState()
    c.setStrokeColor(shade(1))
    c.setFillColor(shade(1))
    // Fine lines blur when small, so drop the net first and then the points.
    if size > 64 {
        net(c, white: shade(1), gray: shade(0.62))
    } else {
        let count = size > 32 ? 6 : 8
        let width: CGFloat = size > 32 ? 32 : size > 16 ? 44 : 62
        for lip in [upper, lower] {
            line(c, edge(lip, count), width)
            if size > 32 { dots(c, edge(lip, count), 38) }
        }
        // Center the line between the lips on a row of pixels to keep it sharp.
        let pixel = 1024 / CGFloat(size), y = (512 / pixel).rounded(.down) * pixel + pixel / 2
        line(c, [CGPoint(x: 207, y: y), CGPoint(x: 817, y: y)], size > 32 ? 48 : pixel)
    }
    return NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!
}

// 18 points at 2x. Solid lips when the camera is on, an outline when it is off.
func menu(on: Bool) -> Data {
    let c = canvas(36)
    c.translateBy(x: 0, y: 36)
    c.scaleBy(x: 36.0 / 720, y: -36.0 / 720)
    c.translateBy(x: -152, y: -150)
    c.setStrokeColor(shade(0))
    c.setFillColor(shade(0))
    c.addLines(between: edge(upper, 8) + edge(lower, 8).reversed())
    c.closePath()
    c.setLineWidth(48)
    c.drawPath(using: on ? .fillStroke : .stroke)
    if on { c.setBlendMode(.clear) }
    line(c, [point(on ? -1.2 : -1, 2), point(on ? 1.2 : 1, 2)], 44)
    c.setBlendMode(.normal)
    if !on { dots(c, [-1, 1].map { point($0, 0) } + [edge(upper, 8)[3], edge(upper, 8)[5], edge(lower, 8)[4]], 40) }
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
