param([int]$AppProcessId,[string]$ImagePath)
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class CropPicker {
 public delegate bool EnumProc(IntPtr hwnd, IntPtr arg);
 [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc callback,IntPtr arg);
 [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr root,EnumProc callback,IntPtr arg);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint process);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd,StringBuilder text,int count);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd,StringBuilder text,int count);
 [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr hwnd);
 [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr hwnd);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr hwnd,uint msg,IntPtr w,string text);
 [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd,uint msg,IntPtr w,IntPtr l);
 public static IntPtr Find(int pid) {
  IntPtr found=IntPtr.Zero;
  EnumWindows((h,a)=>{uint p;GetWindowThreadProcessId(h,out p);var s=new StringBuilder(256);GetWindowText(h,s,256);if(p==pid && s.ToString()=="Choose a portrait image")found=h;return true;},IntPtr.Zero);
  return found;
 }
 public static string Choose(IntPtr dialog,string path) {
  IntPtr edit=IntPtr.Zero;IntPtr open=IntPtr.Zero;var details=new StringBuilder();
  EnumChildWindows(dialog,(h,a)=>{var s=new StringBuilder(256);GetClassName(h,s,256);int id=GetDlgCtrlID(h);if(s.ToString()=="Button"&&id==1)open=h;details.Append(s+"#"+id+" ");if(s.ToString()=="Edit"&&(id==1148||(id==1001&&GetDlgCtrlID(GetParent(h))==1148)))edit=h;return true;},IntPtr.Zero);
  if(edit==IntPtr.Zero)throw new Exception("Filename edit not found: "+details);
  SendMessage(edit,0x000C,IntPtr.Zero,path);
  PostMessage(open,0x00F5,IntPtr.Zero,IntPtr.Zero);
  return "Native Windows filename edit selected and Open invoked. Controls: "+details;
 }
}
"@
$dialog=[IntPtr]::Zero
for($i=0;$i -lt 50;$i++){$dialog=[CropPicker]::Find($AppProcessId);if($dialog -ne [IntPtr]::Zero){break};Start-Sleep -Milliseconds 150}
if($dialog -eq [IntPtr]::Zero){throw 'Image picker not found for isolated process.'}
Start-Sleep -Milliseconds 300
[CropPicker]::Choose($dialog,$ImagePath)


