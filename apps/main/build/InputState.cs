// Windows Core Audio: 只枚举活动录音端点，不读取音频，不修改设备。
using System;
using System.Text;
using System.Runtime.InteropServices;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumerator {}

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IEnumerator {
    void EnumAudioEndpoints(int flow, int mask, out ICollection devices);
    void GetDefaultAudioEndpoint(int flow, int role, out IDevice device);
}

[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ICollection {
    void GetCount(out uint count);
    void Item(uint index, out IDevice device);
}

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IDevice {
    void Activate(ref Guid iid, int context, IntPtr parameters, [MarshalAs(UnmanagedType.Interface)] out IVolume volume);
    void OpenPropertyStore(int mode, out IStore store);
    void GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
}

[StructLayout(LayoutKind.Sequential)]
struct Key { public Guid format; public uint id; }

[StructLayout(LayoutKind.Explicit, Size=24)]
struct Variant {
    [FieldOffset(0)] public ushort type;
    [FieldOffset(8)] public IntPtr value;
}

[ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IStore {
    void GetCount();
    void GetAt();
    void GetValue(ref Key key, out Variant value);
}

[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IVolume {
    void RegisterControlChangeNotify();
    void UnregisterControlChangeNotify();
    void GetChannelCount();
    void SetMasterVolumeLevel();
    void SetMasterVolumeLevelScalar();
    void GetMasterVolumeLevel();
    void GetMasterVolumeLevelScalar();
    void SetChannelVolumeLevel();
    void SetChannelVolumeLevelScalar();
    void GetChannelVolumeLevel();
    void GetChannelVolumeLevelScalar();
    void SetMute();
    void GetMute([MarshalAs(UnmanagedType.Bool)] out bool muted);
}

class InputState {
    [DllImport("ole32.dll")] static extern int PropVariantClear(ref Variant value);

    static void Inspect(IDevice device, string defaultId) {
        IStore store;
        device.OpenPropertyStore(0, out store);
        var key = new Key { format = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), id = 14 };
        Variant name;
        store.GetValue(ref key, out name);
        try {
            if (name.type != 31) return;
            string id;
            device.GetId(out id);
            Guid iid = typeof(IVolume).GUID;
            IVolume volume;
            device.Activate(ref iid, 23, IntPtr.Zero, out volume);
            bool muted;
            volume.GetMute(out muted);
            string label = Convert.ToBase64String(Encoding.UTF8.GetBytes(Marshal.PtrToStringUni(name.value)));
            Console.WriteLine("{0} {1} {2}", id == defaultId ? 1 : 0, muted ? 1 : 0, label);
        } finally { PropVariantClear(ref name); }
    }

    static int Main() {
        try {
            var devices = (IEnumerator)new MMDeviceEnumerator();
            string defaultId = null;
            try {
                IDevice primary;
                devices.GetDefaultAudioEndpoint(1, 0, out primary);
                primary.GetId(out defaultId);
            } catch (COMException) {}
            ICollection inputs;
            devices.EnumAudioEndpoints(1, 1, out inputs);
            uint count;
            inputs.GetCount(out count);
            for (uint i=0; i<count; i++) {
                IDevice device;
                inputs.Item(i, out device);
                try { Inspect(device, defaultId); } catch (COMException) {}
            }
            return 0;
        } catch { return 1; }
    }
}
