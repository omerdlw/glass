# iOS ground truth

`main.swift` is a one-file SwiftUI probe (native `.glassEffect` shapes over `bg.png`);
build with `xcrun --sdk iphonesimulator swiftc -parse-as-library -target arm64-apple-ios26.0-simulator`,
package as an .app (Info.plist, bg.png), install on an iPhone 17 simulator, `simctl io screenshot` → `ios.png`.
`probe2.html` renders variants of a clear material at the same coordinates; `sweep.mjs` (Chrome with
`--remote-debugging-port=9333`) captures each variant, `score.py` scores them against `ios.png`
(blurred, mean-centred error inside the shapes).
