export type Result<T> =
  { kind: "Error"; error: string } | { kind: "Ok"; value: T };

export type ScopeAsset = {
  id: string;
  endpoint: string;
  normalizedGlob: string | undefined;
  type: string;
  tier: string;
  inScope: boolean;
  description: string;
  skills: string[];
};

export type TestingRequirements = {
  intigritiMe: boolean;
  automatedTooling: number | undefined;
  userAgent: string | undefined;
  requestHeader: string | undefined;
  safeHarbour: boolean;
  roeDescription: string;
};

export type RequirementStatus = "todo" | "enforced" | "verified" | "skipped";

export type SecurityRequirementItem = {
  id: string;
  category: string;
  title: string;
  description: string;
  status: RequirementStatus;
  httpqlFilter: string | undefined;
};

export type ProgramProfile = {
  id: string;
  source: "intigriti" | "manual";
  name: string;
  handle: string;
  url: string | undefined;
  confidentiality: string;
  status: string;
  allowlist: string[];
  denylist: string[];
  assets: ScopeAsset[];
  testingRequirements: TestingRequirements;
  requirements: SecurityRequirementItem[];
  updatedAt: number;
};

export type IntigritiProgramSummary = {
  id: string;
  handle: string;
  name: string;
  status: string;
  type: string;
  confidentialityLevel: string;
  maxBounty: string;
  detailUrl: string;
};

export type PluginConfig = {
  intigritiToken: string;
  researcherUsername: string;
  activeProfileId: string | undefined;
  monitorTraffic: boolean;
  createFindingsOnViolation: boolean;
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
};

export type ScopeSyncReport = {
  profileId: string;
  profileName: string;
  checkedAt: number;
  hasChanges: boolean;
  statusChanged: { from: string; to: string } | undefined;
  isSuspendedOrClosed: boolean;
  addedInScope: string[];
  removedInScope: string[];
  addedOutOfScope: string[];
  removedOutOfScope: string[];
  requirementsChanged: boolean;
  summary: string;
  updatedProfile: ProgramProfile;
};

export type TrafficStats = {
  currentRps: number;
  peakRps: number;
  totalInScopeRequests: number;
  missingHeaderCount: number;
  missingUserAgentCount: number;
  rpsLimitExceededCount: number;
  lastViolation: string | undefined;
};
