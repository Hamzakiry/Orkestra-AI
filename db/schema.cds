namespace orkestra;
using { cuid } from '@sap/cds/common';
entity Activities : cuid {
  owner : String(100) not null;
  title : String(90) not null;
  startsAt : Timestamp not null;
  endsAt : Timestamp not null;
  locked : Boolean default false;
  priority : Integer default 2;
  dueAt : Timestamp;
  done : Boolean default false;
  revision : Integer default 1;
}

@assert.unique.run: [owner, source, runId]
entity Reports : cuid {
  owner : String(100) not null;
  source : String(10) not null;
  runId : String(100) not null;
  runDate : Timestamp not null;
  state : String(12) not null;
  summary : String(1500) not null;
  simulation : Boolean not null;
  suggestion : String(90);
  duration : Integer;
  decision : String(12) not null;
  activityID : UUID;
}

entity Receipts {
  key reportID : UUID;
  owner : String(100) not null;
  receivedAt : Timestamp not null;
  channel : String(20) not null;
}

entity DayPlans {
 key owner : String(100);
 key dayKey : String(10);
 settings : LargeString not null;
 canUndo : Boolean default false;
 undoData : LargeString;
 revision : Integer not null;
}

entity Merges {
  key secondaryID : UUID;
  primaryID : UUID not null;
  owner : String(100) not null;
}

entity ImportGates {
 key owner : String(100);
 key source : String(10);
 blocked : Boolean not null;
 changedAt : Timestamp not null;
}
