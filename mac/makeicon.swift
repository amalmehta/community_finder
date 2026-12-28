// Generates AppIcon.iconset (run by build.sh, not part of the app binary).
// The pin from assets/icon.svg: a place holding three linked people. Drawn
// in that file's 512-unit space, so the two stay one drawing.
import AppKit

let sizes = [16, 32, 64, 128, 256, 512, 1024]
let out = URL(fileURLWithPath: CommandLine.arguments[1])
try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)

func draw(_ px: Int) -> Data {
    let s = CGFloat(px)
    let cs = CGColorSpaceCreateDeviceRGB()
    let ctx = CGContext(data: nil, width: px, height: px, bitsPerComponent: 8,
                        bytesPerRow: 0, space: cs,
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!

    // Rounded ground, inset the way modern macOS icons are.
    let inset = s * 0.055
    let rect = CGRect(x: inset, y: inset, width: s - inset * 2, height: s - inset * 2)
    let path = CGPath(roundedRect: rect, cornerWidth: s * 0.222, cornerHeight: s * 0.222,
                      transform: nil)
    ctx.addPath(path)
    ctx.clip()
    // #c8673d at the top left to #8c3a1b at the bottom right, as in the SVG.
    let grad = CGGradient(colorsSpace: cs, colors: [
        CGColor(red: 0.784, green: 0.404, blue: 0.239, alpha: 1),
        CGColor(red: 0.549, green: 0.227, blue: 0.106, alpha: 1)
    ] as CFArray, locations: [0, 1])!
    ctx.drawLinearGradient(grad, start: CGPoint(x: 0, y: s), end: CGPoint(x: s, y: 0),
                           options: [])

    // From here on, assets/icon.svg's coordinates: 512 units, y down.
    let k = (s - inset * 2) / 512
    ctx.translateBy(x: inset, y: s - inset)
    ctx.scaleBy(x: k, y: -k)

    let cream = CGColor(red: 0.984, green: 0.953, blue: 0.918, alpha: 1)
    let rust = CGColor(red: 0.647, green: 0.278, blue: 0.165, alpha: 1)

    // The pin: a 130-unit head over a point at the bottom.
    let pin = CGMutablePath()
    pin.move(to: CGPoint(x: 256, y: 438))
    pin.addCurve(to: CGPoint(x: 126, y: 216), control1: CGPoint(x: 240, y: 438), control2: CGPoint(x: 126, y: 314))
    pin.addCurve(to: CGPoint(x: 256, y: 86), control1: CGPoint(x: 126, y: 144.2), control2: CGPoint(x: 184.2, y: 86))
    pin.addCurve(to: CGPoint(x: 386, y: 216), control1: CGPoint(x: 327.8, y: 86), control2: CGPoint(x: 386, y: 144.2))
    pin.addCurve(to: CGPoint(x: 256, y: 438), control1: CGPoint(x: 386, y: 314), control2: CGPoint(x: 272, y: 438))
    pin.closeSubpath()
    ctx.addPath(pin)
    ctx.setFillColor(cream)
    ctx.fillPath()

    // Three people, linked.
    let nodes = [CGPoint(x: 256, y: 166), CGPoint(x: 210, y: 246), CGPoint(x: 302, y: 246)]
    ctx.setStrokeColor(rust)
    ctx.setLineWidth(15)
    ctx.setLineJoin(.round)
    ctx.addLines(between: nodes)
    ctx.closePath()
    ctx.strokePath()
    ctx.setFillColor(rust)
    for n in nodes {
        ctx.fillEllipse(in: CGRect(x: n.x - 28, y: n.y - 28, width: 56, height: 56))
    }

    let img = ctx.makeImage()!
    let rep = NSBitmapImageRep(cgImage: img)
    return rep.representation(using: .png, properties: [:])!
}

for size in sizes {
    try! draw(size).write(to: out.appendingPathComponent("icon_\(size)x\(size).png"))
    if size <= 512 {
        try! draw(size * 2).write(to: out.appendingPathComponent("icon_\(size)x\(size)@2x.png"))
    }
}
print("iconset written to \(out.path)")
