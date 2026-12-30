import Foundation
import CoreAudio

// 只有输入方向支持静音属性时才返回，缺失时由实际电平判断。
func address(_ selector: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress(mSelector: selector, mScope: scope, mElement: 0)
}

func readUInt(_ id: AudioObjectID, _ key: AudioObjectPropertyAddress) -> UInt32? {
    var key = key
    var size = UInt32(MemoryLayout<UInt32>.size)
    var value: UInt32 = 0
    guard AudioObjectHasProperty(id, &key),
          AudioObjectGetPropertyData(id, &key, 0, nil, &size, &value) == noErr else { return nil }
    return value
}

let system = AudioObjectID(kAudioObjectSystemObject)
let primary = readUInt(system, address(kAudioHardwarePropertyDefaultInputDevice))
var key = address(kAudioHardwarePropertyDevices)
var size: UInt32 = 0
guard AudioObjectGetPropertyDataSize(system, &key, 0, nil, &size) == noErr, size > 0 else { exit(1) }
var devices = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
guard AudioObjectGetPropertyData(system, &key, 0, nil, &size, &devices) == noErr else { exit(1) }
for device in devices {
    var nameKey = address(kAudioObjectPropertyName)
    var name: Unmanaged<CFString>?
    var length = UInt32(MemoryLayout.size(ofValue: name))
    guard let mute = readUInt(device, address(kAudioDevicePropertyMute, kAudioObjectPropertyScopeInput)),
          AudioObjectGetPropertyData(device, &nameKey, 0, nil, &length, &name) == noErr,
          let value = name else { continue }
    let label = value.takeRetainedValue() as String
    print(device == primary ? 1 : 0, mute, Data(label.utf8).base64EncodedString())
}
