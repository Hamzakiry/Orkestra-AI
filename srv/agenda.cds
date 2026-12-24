using { orkestra as db } from '../db/schema';
@path: 'agenda'
@requires: 'authenticated-user'
service Agenda {
  @readonly
  @restrict: [{ grant: 'READ', to: 'AgendaUser', where: 'owner = $user' }]
  entity Activities as projection on db.Activities;
  @readonly
  @restrict: [{ grant: 'READ', to: 'AgendaUser', where: 'owner = $user' }]
  entity Reports as projection on db.Reports;
  @readonly
  @restrict: [{ grant: 'READ', to: 'AgendaUser', where: 'owner = $user' }]
  entity Receipts as projection on db.Receipts;
  @readonly
  @restrict: [{ grant: 'READ', to: 'AgendaUser', where: 'owner = $user' }]
  entity Merges as projection on db.Merges;
  @requires: 'AgendaUser'
  action propose(payload: LargeString) returns LargeString;
  @requires: 'AgendaUser'
  action approvePlan(payload: LargeString, preview: LargeString) returns Boolean;
  @requires: 'AgendaUser'
  action undoPlan(dayKey: String, revision: Integer) returns Boolean;
  @readonly
  @restrict: [{ grant: 'READ', to: 'AgendaUser', where: 'owner = $user' }]
  entity DayPlans as projection on db.DayPlans excluding {undoData};
  @requires: 'AgendaUser'
  action merge(primaryID: UUID, secondaryID: UUID) returns Boolean;
  @readonly
  @restrict: [{ grant: 'READ', to: 'AgendaUser', where: 'owner = $user' }]
  entity ImportGates as projection on db.ImportGates;
  @requires: 'AgendaUser'
  action setImport(source: String, blocked: Boolean) returns Boolean;
  @requires: 'CodexImport'
  action codexStatus(runId: String) returns String;
  @requires: ['AgendaUser','ReportImport','CodexImport']
  action importReports(payload: LargeString) returns Integer;
  @requires: 'AgendaUser'
  action decline(reportID: UUID) returns Boolean;
  @requires: 'AgendaUser'
  action save(ID: UUID, revision: Integer, title: String, day: String, time: String, duration: Integer, locked: Boolean, done: Boolean, priority: Integer, dueAt: String(30), reportID: UUID) returns UUID;
  @requires: 'AgendaUser'
  action remove(ID: UUID, revision: Integer) returns Boolean;
}

