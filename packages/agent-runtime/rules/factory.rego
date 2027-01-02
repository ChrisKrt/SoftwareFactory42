# Was Agenten dürfen. Die Factory fragt diese Regeln vor jedem Werkzeugaufruf.
#
# Eingabe:
#   input.phase    Phase des Auftrags, siehe Phase in src/contract.ts
#   input.action   "read", "write", "shell", "lookup" (Abfrage über das Dashboard) oder "other"
#   input.paths    bei read und write, je Pfad:
#                  path       relativ zum Worktree, mit "/" und ohne Symlinks. Außerhalb: wie der Agent ihn nennt
#                  inside     ob er im Worktree liegt
#                  ambiguous  ob Windows darunter etwas anderes öffnen könnte, als dasteht
#   input.command  bei shell der Befehl
#   input.unsandboxed  bei shell, ob er die Sandbox verlassen will
#   input.tool     bei lookup und other der Name des Werkzeugs
package factory

# Phasen, die schreiben und Befehle ausführen dürfen. Nur sie bekommen die Werkzeuge dafür.
writing_phases := ["implementation"]

# Abfragen, die das Dashboard für den Agenten ausführt. Alle lesen nur.
lookup_tools := ["github_search", "github_ticket", "github_pull_request"]

# Phasen mit Zugriff auf diese Abfragen: nur der Chat mit der Person.
lookup_phases := ["refinement", "discussion"]

# Ohne Schreibrecht, auch für Shell-Befehle und Testläufe. Git, Editoren, Agenten und die Factory führen daraus
# Befehle aus, und zwar außerhalb der Sandbox, oder es sind die Vorgaben der Agenten selbst.
protected_paths := [
	".git",
	".claude",
	".copilot",
	".mcp.json",
	".vscode",
	".github/hooks",
	".github/copilot",
	".github/mcp.json",
	"AGENTS.md",
	".github/agents",
	".github/skills",
	"factory",
	# Früherer Ort der Konfiguration (DR-010).
	"factory.config.json",
]

# Gibt es einen Grund zur Ablehnung, hilft keine Erlaubnis.
default decision := {"effect": "deny", "reason": "Keine Regel erlaubt das."}

decision := {"effect": "deny", "reason": concat(" ", deny)} if {
	count(deny) > 0
} else := {"effect": "ask"} if {
	input.action == "shell"
} else := {"effect": "allow"} if {
	input.action in {"read", "write", "lookup"}
}

deny contains "Dieses Werkzeug ist nicht freigegeben." if not input.action in {"read", "write", "shell", "lookup"}

deny contains sprintf("Die Abfrage %s ist nicht freigegeben.", [input.tool]) if {
	input.action == "lookup"
	not input.tool in lookup_tools
}

deny contains sprintf("In der Phase %s gibt es keine Abfragen.", [input.phase]) if {
	input.action == "lookup"
	not input.phase in lookup_phases
}

deny contains sprintf("Die Phase %s ist nur lesend.", [input.phase]) if {
	input.action in {"write", "shell"}
	not input.phase in writing_phases
}

deny contains "Befehle außerhalb der Sandbox sind nicht erlaubt." if {
	input.action == "shell"
	not input.unsandboxed == false
}

# Steuer- und Richtungszeichen könnten der Person einen anderen Befehl zeigen, als ausgeführt wird.
deny contains "Der Befehl enthält unsichtbare Zeichen und lässt sich nicht verlässlich bestätigen." if {
	input.action == "shell"
	regex.match(`[\x{0}-\x{8}\x{b}\x{c}\x{e}-\x{1f}\x{7f}-\x{9f}\x{200b}\x{200e}\x{200f}\x{202a}-\x{202e}\x{2066}-\x{2069}]`, input.command)
}

deny contains "Der Pfad ist unter Windows mehrdeutig." if {
	some file in input.paths
	file.ambiguous
}

deny contains "Der Pfad liegt außerhalb des Worktrees." if {
	some file in input.paths
	not file.ambiguous
	not file.inside
}

deny contains "Git-, Agenten- und Factory-Konfiguration samt Regeln und Skills des Projekts ist geschützt." if {
	input.action == "write"
	some file in input.paths
	is_protected(lower(file.path))
}

is_protected(path) if {
	some entry in protected_paths
	path == lower(entry)
}

is_protected(path) if {
	some entry in protected_paths
	startswith(path, concat("", [lower(entry), "/"]))
}

# .git gilt in jedem Ordner, etwa in einem Submodul.
is_protected(path) if ".git" in split(path, "/")
