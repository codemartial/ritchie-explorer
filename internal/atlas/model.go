// Package atlas derives the design and topology of a checked program as one model that
// the program navigator displays.
package atlas

const Version = 1

// Model is the design of one program, whose parts refer to each other by identifier.
type Model struct {
	Version      int           `json:"version"`
	Program      Program       `json:"program"`
	Modules      []Module      `json:"modules"`
	Units        []Unit        `json:"units"`
	Routines     []Routine     `json:"routines"`
	Edges        []Edge        `json:"edges"`
	Routes       []Route       `json:"routes"`
	Profiles     []Profile     `json:"profiles"`
	Declarations []Declaration `json:"declarations"`
	References   []Reference   `json:"references"`
	Errors       []Error       `json:"errors"`
	Settings     []Setting     `json:"settings"`
	Files        []File        `json:"files"`
	Measurements []Measurement `json:"measurements"`
}

// Program identifies the source set and its entry routine, which is empty when it has none.
type Program struct {
	Name  string `json:"name"`
	Entry string `json:"entry"`
}

// Span is a range of a source file with one-based lines and half-open byte offsets.
type Span struct {
	File    int `json:"file"`
	Start   int `json:"start"`
	End     int `json:"end"`
	Line    int `json:"line"`
	EndLine int `json:"endLine"`
}

// File is one source file.
type File struct {
	Path   string `json:"path"`
	Module string `json:"module"`
	Text   string `json:"text"`
}

// Module is one module with the modules it refers to and its value types.
type Module struct {
	ID        string   `json:"id"`
	Label     string   `json:"label"`
	Files     []int    `json:"files"`
	DependsOn []string `json:"dependsOn"`
	Types     []Type   `json:"types"`
}

// Type is a declared type that is no unit, such as a struct, an enum, or a view.
type Type struct {
	Kind    string   `json:"kind"`
	Label   string   `json:"label"`
	Comment string   `json:"comment"`
	Fields  []Field  `json:"fields"`
	Members []string `json:"members"`
	Span    Span     `json:"span"`
}

// Field is one field of a type, an entity, an error, or an event.
type Field struct {
	Label   string `json:"label"`
	Type    string `json:"type"`
	Unique  bool   `json:"unique"`
	Key     bool   `json:"key"`
	Default string `json:"default"`
}

// UnitKind is the kind of a unit.
type UnitKind string

const (
	EntryUnit     UnitKind = "entry"
	ServiceUnit   UnitKind = "service"
	EntityUnit    UnitKind = "entity"
	StreamUnit    UnitKind = "stream"
	ChangesUnit   UnitKind = "changes"
	QueriesUnit   UnitKind = "queries"
	FunctionsUnit UnitKind = "functions"
)

// Unit is one component of a module, where the queries of a module form one unit and its local functions another.
type Unit struct {
	ID      string   `json:"id"`
	Kind    UnitKind `json:"kind"`
	Module  string   `json:"module"`
	Label   string   `json:"label"`
	Comment string   `json:"comment"`
	Fields  []Field  `json:"fields"`
	Events  []Event  `json:"events"`
	Entity  string   `json:"entity"`
	Span    Span     `json:"span"`
}

// Event is one event of a stream.
type Event struct {
	Label  string  `json:"label"`
	Fields []Field `json:"fields"`
	Span   Span    `json:"span"`
}

// RoutineKind is the kind of a routine.
type RoutineKind string

const (
	MainRoutine      RoutineKind = "main"
	ServiceRoutine   RoutineKind = "service"
	ConsumerRoutine  RoutineKind = "consumer"
	EntityRoutine    RoutineKind = "entity"
	InvariantRoutine RoutineKind = "invariant"
	QueryRoutine     RoutineKind = "query"
	ViewRoutine      RoutineKind = "view"
	StructRoutine    RoutineKind = "struct"
	FunctionRoutine  RoutineKind = "function"
)

// Routine is one body of the program with its contract, where Raises holds every error that can leave it.
type Routine struct {
	ID        string      `json:"id"`
	Unit      string      `json:"unit"`
	Kind      RoutineKind `json:"kind"`
	Label     string      `json:"label"`
	Signature string      `json:"signature"`
	Comment   string      `json:"comment"`
	Params    []Field     `json:"params"`
	Results   []string    `json:"results"`
	Declares  []string    `json:"declares"`
	Raises    []string    `json:"raises"`
	Opaque    bool        `json:"opaque"`
	Mutates   bool        `json:"mutates"`
	Published bool        `json:"published"`
	Effects   []Effect    `json:"effects"`
	Steps     []Step      `json:"steps"`
	Span      Span        `json:"span"`
}

// Effect is one use of the platform by a routine, such as output, the clock, or a random source.
type Effect struct {
	Kind  string `json:"kind"`
	Label string `json:"label"`
	Span  Span   `json:"span"`
}

// Step is one statement of a body in source order, with its edges outside its arms and with its nested bodies as arms.
type Step struct {
	Kind  string `json:"kind"`
	Label string `json:"label"`
	Edges []int  `json:"edges"`
	Arms  []Arm  `json:"arms"`
	Span  Span   `json:"span"`
}

// Arm is one nested body of a step, such as a branch, a loop body, or the arm of a handler.
type Arm struct {
	Label string `json:"label"`
	Steps []Step `json:"steps"`
	Span  Span   `json:"span"`
}

// EdgeKind is the kind of a relation between two parts of the program.
type EdgeKind string

const (
	CallEdge    EdgeKind = "call"
	MessageEdge EdgeKind = "message"
	CreateEdge  EdgeKind = "create"
	LookupEdge  EdgeKind = "lookup"
	QueryEdge   EdgeKind = "query"
	ReadEdge    EdgeKind = "read"
	PublishEdge EdgeKind = "publish"
	CancelEdge  EdgeKind = "cancel"
	ConsumeEdge EdgeKind = "consume"
	LagEdge     EdgeKind = "lag"
	RewindEdge  EdgeKind = "rewind"
)

// Edge is one use of a routine or a unit at one place, where a consume edge leads from a stream to its consumer.
type Edge struct {
	ID         int      `json:"id"`
	Kind       EdgeKind `json:"kind"`
	From       string   `json:"from"`
	To         string   `json:"to"`
	Event      string   `json:"event"`
	Remote     bool     `json:"remote"`
	Loop       bool     `json:"loop"`
	Branch     bool     `json:"branch"`
	Concurrent bool     `json:"concurrent"`
	WaitedAt   int      `json:"waitedAt"`
	Delay      string   `json:"delay"`
	Recurs     bool     `json:"recurs"`
	Raises     []string `json:"raises"`
	Handles    []string `json:"handles"`
	HandlesAny bool     `json:"handlesAny"`
	Span       Span     `json:"span"`
}

// Route is one service method that the program serves over HTTP, where Explicit marks a registration in source.
type Route struct {
	Routine  string `json:"routine"`
	Path     string `json:"path"`
	External bool   `json:"external"`
	Explicit bool   `json:"explicit"`
	Budget   string `json:"budget"`
	Span     Span   `json:"span"`
}

// Profile is one arrangement of the program in containers, where Available marks a target that the compiler builds.
type Profile struct {
	ID         string      `json:"id"`
	Label      string      `json:"label"`
	Target     string      `json:"target"`
	Available  bool        `json:"available"`
	Summary    string      `json:"summary"`
	Containers []Container `json:"containers"`
}

// ContainerKind is the kind of a container.
type ContainerKind string

const (
	ProcessContainer ContainerKind = "process"
	GatewayContainer ContainerKind = "gateway"
	RunContainer     ContainerKind = "run"
	StoreContainer   ContainerKind = "store"
	LogContainer     ContainerKind = "log"
)

// Container is one part of a profile that runs or stores data on its own, with its units and the storage that it uses.
type Container struct {
	ID      string        `json:"id"`
	Kind    ContainerKind `json:"kind"`
	Label   string        `json:"label"`
	Form    string        `json:"form"`
	Scaling string        `json:"scaling"`
	Units   []string      `json:"units"`
	Uses    []string      `json:"uses"`
}

// Reach states from where a declaration can be used.
type Reach string

const (
	AnyModule   Reach = "any"
	OwnModule   Reach = "module"
	OwnMethods  Reach = "methods"
	RuntimeOnly Reach = "runtime"
)

// Declaration is one declaration of a module with its reach and the rule of the language that decides it.
type Declaration struct {
	ID     string `json:"id"`
	Module string `json:"module"`
	Kind   string `json:"kind"`
	Label  string `json:"label"`
	Owner  string `json:"owner"`
	Reach  Reach  `json:"reach"`
	Rule   string `json:"rule"`
	Span   Span   `json:"span"`
}

// Reference is one use of a declaration in source, where From is the routine or the declaration that contains it.
type Reference struct {
	From   string `json:"from"`
	Module string `json:"module"`
	To     string `json:"to"`
	Role   string `json:"role"`
	Span   Span   `json:"span"`
}

// Error is one error type with the HTTP status of a response that carries it.
type Error struct {
	ID       string  `json:"id"`
	Label    string  `json:"label"`
	Module   string  `json:"module"`
	Declared bool    `json:"declared"`
	Status   int     `json:"status"`
	Fields   []Field `json:"fields"`
	Span     Span    `json:"span"`
}

// Setting is one environment variable of the runtime that applies to the program.
type Setting struct {
	Variable string     `json:"variable"`
	Default  string     `json:"default"`
	Meaning  string     `json:"meaning"`
	Applies  []UnitKind `json:"applies"`
}

// Measurement is one runtime observation of a unit, a routine, or an edge, which the compiler does not supply.
type Measurement struct {
	Subject string  `json:"subject"`
	Metric  string  `json:"metric"`
	Value   float64 `json:"value"`
	Unit    string  `json:"unit"`
	Source  string  `json:"source"`
}
