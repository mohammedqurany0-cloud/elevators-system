' ============================================================
' نظام المصاعد — المشغّل الصامت (start-silent.vbs)
' يبدأ النظام **دون أي نافذة سوداء أو شاشة أوامر** على الإطلاق:
'   - يشغّل start-windows.bat مخفيًا تمامًا (نافذة 0 = لا تظهر أبدًا)
'   - ينتظر جاهزية الخادم ثم تفتح نافذة النظام تلقائيًا (بواسطة ملف البات نفسه)
'   - إن فشل البدء بعد دقيقتين تظهر رسالة واحدة تشرح مكان ملف السجل
' هذا الملف هو الهدف المُستخدم في اختصار سطح المكتب وقائمة ابدأ،
' لذلك لا تظهر شاشة "النظام يعمل" السوداء مرة أخرى أبدًا.
' ============================================================
Option Explicit
Dim shell, fso, root, bat
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(WScript.ScriptFullName)
bat = """" & root & "\start-windows.bat"""

' ---- تشغيل مخفي تمامًا: 0 = نافذة مخفية، False = لا ينتظر انتهاء البات ----

' v90: ELV_SILENT marker is inherited by start-windows.bat when launched from here,
' so it continues silently; if the bat is run directly (double-click or old shortcut)
' it relaunches itself through this hidden script and closes its window at once.
shell.Environment("PROCESS").Item("ELV_SILENT") = "1"

shell.Run bat, 0, False

' ---- التحقق من جاهزية الخادم حتى ~120 ثانية ----
Dim http, ready, i
ready = False
For i = 1 To 60
  WScript.Sleep 2000
  On Error Resume Next
  Set http = CreateObject("MSXML2.XMLHTTP")
  http.open "GET", "http://127.0.0.1:3000/", False
  http.send
  If Err.Number = 0 And http.status < 500 Then ready = True
  On Error GoTo 0
  Set http = Nothing
  If ready Then Exit For
Next

' ---- رسالة واحدة فقط عند فشل البدء (وإلا لا شيء يظهر سوى نافذة النظام) ----
If Not ready Then
  MsgBox "لم يبدأ النظام في الوقت المتوقع." & vbCrLf & vbCrLf & _
         "لمعرفة السبب افتح ملف السجل داخل مجلد البرنامج:" & vbCrLf & _
         "logs\server-log.txt" & vbCrLf & vbCrLf & _
         "أو شغّل ملف start-windows.bat يدويًا لقراءة رسالة الخطأ مباشرة.", _
         vbExclamation, "نظام المصاعد"
End If
WScript.Quit
