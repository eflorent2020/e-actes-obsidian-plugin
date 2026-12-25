-- alex-app.fr : conversion d'un .docx en PDF par Microsoft Word pour Mac (export des actes, src/export/pdf.ts).
-- Usage : osascript word-pdf.applescript <entrée.docx> <sortie.pdf>   (chemins POSIX absolus)
--
-- Les deux fichiers sont dans le conteneur de Word (~/Library/Containers/com.microsoft.Word/Data/…) : Word, qui est
-- « bac à sable », y lit et écrit sans demander d'accès aux fichiers.
-- Première utilisation : macOS demande d'autoriser Obsidian à contrôler Microsoft Word (Réglages Système →
-- Confidentialité et sécurité → Automatisation). Word n'est quitté que s'il n'était pas déjà ouvert.
on run argv
	set inPath to item 1 of argv
	set outPath to item 2 of argv
	set inFile to POSIX file inPath
	set wasRunning to application id "com.microsoft.Word" is running
	tell application id "com.microsoft.Word"
		with timeout of 180 seconds
			open inFile
			set theDoc to active document
			try
				save as theDoc file name outPath file format format PDF
			on error errMsg number errNum
				close theDoc saving no
				if not wasRunning then quit saving no
				error errMsg number errNum
			end try
			close theDoc saving no
			if not wasRunning then quit saving no
		end timeout
	end tell
end run
