import Vision
import CoreImage
import AppKit
let a = CommandLine.arguments
let url = URL(fileURLWithPath: a[1])
let r = a[3].split(separator: ",").map{ CGFloat(Double($0)!) } // x,y,w,h top-left
let up = CGFloat(Double(a[4])!)
var ci = CIImage(contentsOf: url)!
let H = ci.extent.height
ci = ci.cropped(to: CGRect(x: r[0], y: H-r[1]-r[3], width: r[2], height: r[3])).transformed(by: CGAffineTransform(translationX: -r[0], y: -(H-r[1]-r[3])))
ci = ci.applyingFilter("CILanczosScaleTransform", parameters: ["inputScale": up, "inputAspectRatio": 1.0])
let ctx = CIContext()
let cg = ctx.createCGImage(ci, from: CGRect(x:0,y:0,width:r[2]*up,height:r[3]*up))!
let h = VNImageRequestHandler(cgImage: cg)
let req = VNGenerateForegroundInstanceMaskRequest()
try h.perform([req])
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
try ctx.writePNGRepresentation(of: CIImage(cgImage: cg), to: URL(fileURLWithPath: a[2]+"_rgb.png"), format: .RGBA8, colorSpace: cs)
guard let res = req.results?.first else { print("none"); exit(1) }
print("instances", res.allInstances.count)
for i in res.allInstances {
  let b = try res.generateScaledMaskForImage(forInstances: IndexSet(integer: i), from: h)
  try ctx.writePNGRepresentation(of: CIImage(cvPixelBuffer: b), to: URL(fileURLWithPath: a[2]+"_m\(i).png"), format: .RGBA8, colorSpace: cs)
}
