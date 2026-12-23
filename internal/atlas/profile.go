// This file arranges the units of a program in the containers of each deployment
// profile.
package atlas

import (
	"cmp"
	"slices"
)

const (
	monolith     = "monolith"
	multiProcess = "multi-process"
	cluster      = "cluster"

	oneWriter = "one writer for each instance"
	replicas  = "scales with replicas"

	planned = " The compiler does not build this target yet, and the layout follows the current direction of the platform."
)

// forms are the forms of the containers of a planned profile and the scaling of its stateless workloads.
type forms struct {
	resident, run, stateless string
}

// profiles returns the profiles of a program, with the default profile first.
func profiles(m *Model) []Profile {
	return []Profile{
		{ID: monolith, Label: "Monolith", Target: "monolith", Available: true, Containers: together(m),
			Summary: whole(m)},
		{ID: multiProcess, Label: "Multi-process", Target: "systemd", Containers: apart(m, multiProcess, forms{resident: "service", run: "one-shot service"}),
			Summary: "Each service, each entity type, and the queries of each module run in a process of their own on one machine." + planned},
		{ID: cluster, Label: "Cluster", Target: "kubernetes", Containers: apart(m, cluster, forms{resident: "workload", run: "job", stateless: replicas}),
			Summary: "Each service, each entity type, and the queries of each module are a workload of a cluster, and main runs as a job." + planned},
	}
}

// whole returns the summary of the profile that runs a program in one process.
func whole(m *Model) string {
	summary := "One process runs the whole program"
	if len(m.Routes) > 0 {
		summary += " and serves its HTTP routes"
	}
	if has(m, EntityUnit, StreamUnit, ChangesUnit) {
		summary += ". One database file holds its data"
	}
	return summary + "."
}

// recorded reports whether a unit is a declared stream or the change stream of an entity.
func recorded(u Unit) bool { return u.Kind == StreamUnit || u.Kind == ChangesUnit }

// storage returns a container that holds data, with the units of a program that it holds.
func storage(m *Model, id string, kind ContainerKind, label, form string, holds func(Unit) bool) Container {
	c := Container{ID: id, Kind: kind, Label: label, Form: form, Units: []string{}, Uses: []string{}}
	for _, u := range m.Units {
		if holds(u) {
			c.Units = append(c.Units, u.ID)
		}
	}
	return c
}

// has reports whether a program has a unit of one of some kinds.
func has(m *Model, kinds ...UnitKind) bool {
	return slices.ContainsFunc(m.Units, func(u Unit) bool { return slices.Contains(kinds, u.Kind) })
}

// together returns the containers of a profile that runs every unit in one process.
func together(m *Model) []Container {
	process := storage(m, monolith+"/process", ProcessContainer, m.Program.Name, "process", func(u Unit) bool { return !recorded(u) && u.Kind != FunctionsUnit })
	if !has(m, EntityUnit, StreamUnit, ChangesUnit) {
		return []Container{process}
	}
	file := storage(m, monolith+"/store", StoreContainer, "store", "database file", recorded)
	process.Uses = append(process.Uses, file.ID)
	return []Container{process, file}
}

// apart returns the containers of a profile that runs each unit on its own, with an entity beside its change stream.
func apart(m *Model, profile string, f forms) []Container {
	out := []Container{}
	if len(m.Routes) > 0 {
		out = append(out, Container{ID: profile + "/gateway", Kind: GatewayContainer, Label: "gateway", Form: f.resident, Units: []string{}, Uses: []string{}})
	}
	store, log := profile+"/store", profile+"/log"
	users := streamUsers(m)
	for _, u := range m.Units {
		c := Container{ID: profile + "/" + u.ID, Kind: ProcessContainer, Label: u.Label, Form: f.resident, Units: []string{u.ID}, Uses: []string{}}
		switch u.Kind {
		case EntryUnit:
			c.Kind, c.Form = RunContainer, f.run
		case EntityUnit:
			c.Scaling, c.Uses = oneWriter, append(c.Uses, store)
			for _, changes := range m.Units {
				if changes.Kind == ChangesUnit && changes.Entity == u.ID {
					c.Units = append(c.Units, changes.ID)
				}
			}
		case QueriesUnit:
			c.Label, c.Scaling = "queries of "+u.Module, f.stateless
		case ServiceUnit:
			c.Scaling = f.stateless
		default:
			continue
		}
		if users[u.ID] {
			c.Uses = append(c.Uses, log)
		}
		out = append(out, c)
	}
	slices.SortStableFunc(out, func(a, b Container) int { return cmp.Compare(rank(a), rank(b)) })
	if has(m, EntityUnit) {
		out = append(out, storage(m, store, StoreContainer, "entity store", "store", func(Unit) bool { return false }))
	}
	if has(m, StreamUnit) {
		out = append(out, storage(m, log, LogContainer, "event log", "log", func(u Unit) bool { return u.Kind == StreamUnit }))
	}
	return out
}

// rank orders the gateway and the run of a program before its other processes.
func rank(c Container) int {
	return slices.Index([]ContainerKind{GatewayContainer, RunContainer, ProcessContainer}, c.Kind)
}

// streamUsers returns the units whose routines, or the local functions that these call, use a declared stream.
func streamUsers(m *Model) map[string]bool {
	units, streams := map[string]string{}, map[string]bool{}
	for _, u := range m.Units {
		streams[u.ID] = u.Kind == StreamUnit
	}
	for _, r := range m.Routines {
		units[r.ID] = r.Unit
	}
	uses := map[string]bool{}
	for _, e := range m.Edges {
		if streams[e.To] {
			uses[e.From] = true
		}
		if streams[e.From] {
			uses[e.To] = true
		}
	}
	for changed := true; changed; {
		changed = false
		for _, e := range m.Edges {
			if !e.Remote && uses[e.To] && !uses[e.From] {
				uses[e.From], changed = true, true
			}
		}
	}
	users := map[string]bool{}
	for routine := range uses {
		users[units[routine]] = true
	}
	return users
}
