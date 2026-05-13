Dim dir, shell
dir  = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = dir
shell.Run dir & "\.venv\Scripts\python.exe app.py", 0, False
WScript.Sleep 2500
shell.Run "http://localhost:3000"