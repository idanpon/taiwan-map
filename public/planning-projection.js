import { derivePreparation } from './planning-readiness.js';
import { deadlineProjection } from './planning-targets.js';
import { deriveSchedule } from './planning-schedule.js';

export function derivePlanning(s,now){
  const derived=derivePreparation(s,now);
  derived.deadlines=deadlineProjection(s);derived.schedule=deriveSchedule(s,now);
  derived.completeness.schedule='supported';
  derived.issues.push(...derived.schedule.issues);
  return derived;
}
