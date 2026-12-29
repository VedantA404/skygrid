export type CaseStatus = 'OPEN' | 'IN_PROGRESS' | 'UNDER_REVIEW' | 'CLOSED' | 'ARCHIVED';
export type CasePriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type EvidenceType =
  | 'AIRCRAFT_IDENTITY'
  | 'AIRCRAFT_TRACK'
  | 'FLIGHT_INTELLIGENCE'
  | 'PATTERN_DETECTION'
  | 'MONITORING_ZONE'
  | 'ALERT'
  | 'INCIDENT'
  | 'CONFLICT_EVENT'
  | 'AIRSPACE_ANALYTICS';

export type EvidenceSourceKind =
  | 'RECORDED_OBSERVATION'
  | 'DERIVED_METRIC'
  | 'EXPERIMENTAL_CORRELATION'
  | 'ANALYST_INPUT';

export interface InvestigationCase {
  id: number;
  caseRef: string;
  title: string;
  description: string;
  status: CaseStatus;
  priority: CasePriority;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  closedAt: number | null;
  evidenceCount: number;
  noteCount: number;
}

export interface CaseCounts {
  total: number;
  open: number;
  inProgress: number;
  underReview: number;
  closed: number;
  archived: number;
}

export interface EvidenceRecord {
  id: number;
  caseId: number;
  evidenceType: EvidenceType;
  sourceKind: EvidenceSourceKind;
  sourceRef: string;
  aircraftIcao24: string | null;
  observedAt: number | null;
  observedEndAt: number | null;
  description: string;
  provenance: string;
  dataQuality: string | null;
  snapshot: Record<string, unknown> | null;
  addedAt: number;
}

export interface NoteRevision {
  revision: number;
  content: string;
  updatedAt: number;
}

export interface InvestigationNote {
  id: number;
  caseId: number;
  content: string;
  pinned: boolean;
  revisionCount: number;
  revisions: NoteRevision[];
  createdAt: number;
  updatedAt: number;
}

export interface InvestigationActivity {
  id: number;
  caseId: number;
  action: string;
  detail: string;
  metadata: Record<string, unknown> | null;
  createdAt: number;
}

export interface InvestigationTimelineItem {
  id: string;
  category: 'EVENT' | 'EVIDENCE_ADDED' | 'NOTE' | 'ACTIVITY';
  timestamp: number;
  addedAt?: number;
  label: string;
  detail: string;
  sourceKind?: EvidenceSourceKind;
  evidenceType?: EvidenceType;
  aircraftIcao24?: string | null;
  link?: string | null;
}

export interface InvestigationSummary {
  caseRef: string;
  generatedAt: string;
  overview: string;
  aircraftInvolved: string[];
  observationPeriod: {
    startUtc: string | null;
    endUtc: string | null;
  };
  recordedActivity: string[];
  flightIntelligenceMetrics: string[];
  associatedAlerts: string[];
  associatedIncidents: string[];
  detectedPatterns: string[];
  experimentalProximityCorrelations: string[];
  dataQualityAndLimitations: string[];
  analystNotesSummary: string[];
  unresolvedQuestions: string[];
  experimentalDisclaimer: string;
}

export interface AddEvidencePayload {
  evidenceType: EvidenceType;
  sourceRef: string;
  sourceKind?: EvidenceSourceKind;
  aircraftIcao24?: string | null;
  observedAt?: number | null;
  observedEndAt?: number | null;
  description?: string;
  provenance?: string;
  dataQuality?: string | null;
  snapshot?: Record<string, unknown> | null;
}
