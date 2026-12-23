// This file lists the environment variables of the runtime that apply to a program.
package atlas

import (
	"slices"
	"strconv"

	"ritchie.dev/rlr"
	"ritchie.dev/rlr/mesh"
	"ritchie.dev/rlr/stream"
	"ritchie.dev/rlr/view"
)

// runtimeSetting is a setting with the test that a program needs to pass for it to apply.
type runtimeSetting struct {
	Setting
	used func(m *Model) bool
}

var runtimeSettings = []runtimeSetting{
	{Setting{rlr.EntryBudgetEnv, strconv.FormatInt(mesh.DefaultBudget.Milliseconds(), 10), "The time in milliseconds that a call from main or a served request has, unless its route states a budget.", []UnitKind{EntryUnit, ServiceUnit}}, serves},
	{Setting{rlr.OutboundLimitEnv, strconv.Itoa(mesh.DefaultLimit), "The number of calls that one invocation has in flight at a time.", []UnitKind{EntryUnit, ServiceUnit}}, serves},
	{Setting{rlr.LogLevelEnv, strconv.Itoa(rlr.DefaultLogLevel), "What the program reports on standard error, from 0 for nothing to 3 for every error, where 2 adds each error that leaves a service method.", []UnitKind{EntryUnit, ServiceUnit}}, always},
	{Setting{rlr.MessageCapacityEnv, strconv.Itoa(rlr.DefaultMessageCapacity), "The number of messages that wait for one destination unit. A further send raises Rejected!.", []UnitKind{ServiceUnit, EntityUnit}}, sendsMessages},
	{Setting{rlr.MessageWorkersEnv, strconv.Itoa(rlr.DefaultMessageWorkers), "The number of messages that one destination unit executes at a time.", []UnitKind{ServiceUnit, EntityUnit}}, sendsMessages},
	{Setting{stream.DeadlineEnv, strconv.FormatInt(stream.DefaultDeadline.Milliseconds(), 10), "The time in milliseconds that a consumer has for one event.", []UnitKind{ServiceUnit}}, consumes},
	{Setting{stream.WorkersEnv, strconv.Itoa(stream.DefaultWorkers), "The number of events that one consumer executes at a time.", []UnitKind{ServiceUnit}}, consumes},
	{Setting{stream.WindowEnv, strconv.Itoa(stream.DefaultWindow), "The number of unsettled events that one consumer holds in memory.", []UnitKind{ServiceUnit}}, consumes},
	{Setting{stream.QuarantineEnv, strconv.Itoa(stream.DefaultQuarantine), "The number of failed events that one consumer sets aside.", []UnitKind{ServiceUnit}}, consumes},
	{Setting{stream.RetentionEnv, "0", "The number of events that one stream keeps, where 0 keeps every event.", []UnitKind{StreamUnit, ChangesUnit}}, always},
	{Setting{view.DeadlineEnv, view.DefaultDeadline.String(), "The time in which a loop over a query fetches its rows.", []UnitKind{QueriesUnit}}, queries},
	{Setting{view.BatchEnv, strconv.Itoa(view.DefaultBatch), "The number of bytes of rows that a loop over a query fetches at a time.", []UnitKind{QueriesUnit}}, queries},
}

func always(*Model) bool { return true }

// serves reports whether a program has a service.
func serves(m *Model) bool {
	return slices.ContainsFunc(m.Units, func(u Unit) bool { return u.Kind == ServiceUnit })
}

// sendsMessages reports whether a program sends a message.
func sendsMessages(m *Model) bool { return uses(m, MessageEdge) }

// consumes reports whether a program has a consumer.
func consumes(m *Model) bool { return uses(m, ConsumeEdge) }

// queries reports whether a program declares a query.
func queries(m *Model) bool {
	return slices.ContainsFunc(m.Routines, func(r Routine) bool { return r.Kind == QueryRoutine })
}

// uses reports whether a program has an edge of a kind.
func uses(m *Model, kind EdgeKind) bool {
	return slices.ContainsFunc(m.Edges, func(e Edge) bool { return e.Kind == kind })
}

// settings returns the settings that apply to a program, each with the kinds of units that the program has.
func settings(m *Model) []Setting {
	out := []Setting{}
	for _, s := range runtimeSettings {
		applies := slices.DeleteFunc(slices.Clone(s.Applies), func(kind UnitKind) bool {
			return !slices.ContainsFunc(m.Units, func(u Unit) bool { return u.Kind == kind })
		})
		if len(applies) > 0 && s.used(m) {
			s.Applies = applies
			out = append(out, s.Setting)
		}
	}
	return out
}
