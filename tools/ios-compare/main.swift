import SwiftUI

struct Probe: View {
  let bg = UIImage(contentsOfFile: Bundle.main.path(forResource: "bg", ofType: "png")!)!
  var body: some View {
    ZStack(alignment: .topLeading) {
      Image(uiImage: bg).resizable().frame(width: 402, height: 874)
      Color.clear.frame(width: 360, height: 220).glassEffect(.regular, in: RoundedRectangle(cornerRadius: 32)).offset(x: 20, y: 100)
      Color.clear.frame(width: 200, height: 56).glassEffect(.regular, in: Capsule()).offset(x: 20, y: 380)
      Color.clear.frame(width: 120, height: 120).glassEffect(.clear, in: Circle()).offset(x: 20, y: 480)
      Color.clear.frame(width: 90, height: 48).glassEffect(.clear, in: Capsule()).offset(x: 200, y: 500)
      Color.clear.frame(width: 360, height: 72).glassEffect(.regular, in: Capsule()).offset(x: 20, y: 680)
    }
    .frame(width: 402, height: 874, alignment: .topLeading)
    .ignoresSafeArea()
  }
}

@main struct App: SwiftUI.App { var body: some Scene { WindowGroup { Probe() } } }
