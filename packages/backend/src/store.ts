import type { SDK } from "caido:plugin";
import type { Request } from "caido:utils";

import {
  cleanRequirementToken,
  interpolateResearcherVariables,
} from "./parser";
import type {
  PluginConfig,
  ProgramProfile,
  RequirementStatus,
  TrafficStats,
} from "./types";

let cachedConfig: PluginConfig = {
  intigritiToken: "",
  researcherUsername: "",
  activeProfileId: undefined,
  monitorTraffic: true,
  createFindingsOnViolation: false,
  autoSyncEnabled: true,
  autoSyncIntervalMinutes: 5,
};

let cachedProfiles: ProgramProfile[] = [];
let dbInitialized = false;

const requestTimestamps: number[] = [];

const trafficStats: TrafficStats = {
  currentRps: 0,
  peakRps: 0,
  totalInScopeRequests: 0,
  missingHeaderCount: 0,
  missingUserAgentCount: 0,
  rpsLimitExceededCount: 0,
  lastViolation: undefined,
};

const ensureDb = async (sdk: SDK) => {
  const db = await sdk.meta.db();
  if (!dbInitialized) {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS scopey_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        data TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS scopey_profiles (
        id TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);

    const configStmt = await db.prepare(
      "SELECT data FROM scopey_config WHERE id = 1",
    );
    const configRow = await configStmt.get<{ data: string }>();
    if (configRow !== undefined && configRow.data !== "") {
      try {
        const parsed = JSON.parse(configRow.data) as Partial<PluginConfig>;
        cachedConfig = {
          intigritiToken:
            typeof parsed.intigritiToken === "string"
              ? parsed.intigritiToken
              : "",
          researcherUsername:
            typeof parsed.researcherUsername === "string"
              ? parsed.researcherUsername
              : "",
          activeProfileId:
            typeof parsed.activeProfileId === "string" &&
            parsed.activeProfileId !== ""
              ? parsed.activeProfileId
              : undefined,
          monitorTraffic:
            typeof parsed.monitorTraffic === "boolean"
              ? parsed.monitorTraffic
              : true,
          createFindingsOnViolation:
            typeof parsed.createFindingsOnViolation === "boolean"
              ? parsed.createFindingsOnViolation
              : false,
          autoSyncEnabled:
            typeof parsed.autoSyncEnabled === "boolean"
              ? parsed.autoSyncEnabled
              : true,
          autoSyncIntervalMinutes:
            typeof parsed.autoSyncIntervalMinutes === "number" &&
            parsed.autoSyncIntervalMinutes >= 1
              ? parsed.autoSyncIntervalMinutes
              : 5,
        };
      } catch {
        cachedConfig = {
          intigritiToken: "",
          researcherUsername: "",
          activeProfileId: undefined,
          monitorTraffic: true,
          createFindingsOnViolation: false,
          autoSyncEnabled: true,
          autoSyncIntervalMinutes: 5,
        };
      }
    }

    const profilesStmt = await db.prepare(
      "SELECT data FROM scopey_profiles ORDER BY updated_at DESC",
    );
    const rows = await profilesStmt.all<{ data: string }>();
    const loaded: ProgramProfile[] = [];
    rows.forEach((row) => {
      try {
        const parsed = JSON.parse(row.data) as ProgramProfile;
        if (typeof parsed.id === "string" && parsed.id !== "") {
          loaded.push(parsed);
        }
      } catch {
        return;
      }
    });
    cachedProfiles = loaded;
    dbInitialized = true;
  }
  return db;
};

export const getConfigStore = async (sdk: SDK): Promise<PluginConfig> => {
  await ensureDb(sdk);
  return cachedConfig;
};

export const saveConfigStore = async (
  sdk: SDK,
  nextConfig: PluginConfig,
): Promise<PluginConfig> => {
  const db = await ensureDb(sdk);
  cachedConfig = nextConfig;
  const stmt = await db.prepare(
    "INSERT INTO scopey_config (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data",
  );
  await stmt.run(JSON.stringify(cachedConfig));
  return cachedConfig;
};

export const getProfilesStore = async (sdk: SDK): Promise<ProgramProfile[]> => {
  await ensureDb(sdk);
  return cachedProfiles;
};

export const upsertProfileStore = async (
  sdk: SDK,
  profile: ProgramProfile,
): Promise<ProgramProfile> => {
  const db = await ensureDb(sdk);
  const existingIdx = cachedProfiles.findIndex((p) => p.id === profile.id);
  if (existingIdx !== -1) {
    cachedProfiles.splice(existingIdx, 1);
  }
  cachedProfiles.unshift(profile);

  const stmt = await db.prepare(
    "INSERT INTO scopey_profiles (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
  );
  await stmt.run(profile.id, JSON.stringify(profile), profile.updatedAt);

  if (cachedConfig.activeProfileId === undefined) {
    await saveConfigStore(sdk, {
      ...cachedConfig,
      activeProfileId: profile.id,
    });
  }

  return profile;
};

export const deleteProfileStore = async (
  sdk: SDK,
  profileId: string,
): Promise<boolean> => {
  const db = await ensureDb(sdk);
  cachedProfiles = cachedProfiles.filter((p) => p.id !== profileId);
  const stmt = await db.prepare("DELETE FROM scopey_profiles WHERE id = ?");
  await stmt.run(profileId);

  if (cachedConfig.activeProfileId === profileId) {
    const nextActive = cachedProfiles[0]?.id;
    await saveConfigStore(sdk, {
      ...cachedConfig,
      activeProfileId: nextActive,
    });
  }
  return true;
};

export const updateRequirementStatusStore = async (
  sdk: SDK,
  profileId: string,
  requirementId: string,
  status: RequirementStatus,
): Promise<ProgramProfile | undefined> => {
  await ensureDb(sdk);
  const target = cachedProfiles.find((p) => p.id === profileId);
  if (target === undefined) {
    return undefined;
  }

  const updatedRequirements = target.requirements.map((req) =>
    req.id === requirementId ? { ...req, status } : req,
  );

  const updatedProfile: ProgramProfile = {
    ...target,
    requirements: updatedRequirements,
    updatedAt: Date.now(),
  };

  return upsertProfileStore(sdk, updatedProfile);
};

export const getTrafficStatsStore = (): TrafficStats => {
  const now = Date.now();
  while (
    requestTimestamps.length > 0 &&
    (requestTimestamps[0] ?? 0) < now - 1000
  ) {
    requestTimestamps.shift();
  }
  trafficStats.currentRps = requestTimestamps.length;
  return { ...trafficStats };
};

export const resetTrafficStatsStore = (): TrafficStats => {
  requestTimestamps.length = 0;
  trafficStats.currentRps = 0;
  trafficStats.peakRps = 0;
  trafficStats.totalInScopeRequests = 0;
  trafficStats.missingHeaderCount = 0;
  trafficStats.missingUserAgentCount = 0;
  trafficStats.rpsLimitExceededCount = 0;
  trafficStats.lastViolation = undefined;
  return { ...trafficStats };
};

const matchesGlob = (host: string, glob: string): boolean => {
  const cleanHost = host.toLowerCase();
  const cleanGlob = glob.toLowerCase();
  if (cleanGlob === cleanHost) {
    return true;
  }
  if (cleanGlob.startsWith("*.")) {
    const suffix = cleanGlob.slice(2);
    return cleanHost === suffix || cleanHost.endsWith(`.${suffix}`);
  }
  if (cleanGlob.startsWith("*")) {
    const suffix = cleanGlob.slice(1);
    return cleanHost.endsWith(suffix);
  }
  if (cleanGlob.includes("*")) {
    const regexStr =
      "^" +
      cleanGlob
        .split("*")
        .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
        .join(".*") +
      "$";
    return new RegExp(regexStr, "i").test(cleanHost);
  }
  return false;
};

const isHostInProfileScope = (
  host: string,
  profile: ProgramProfile,
): boolean => {
  if (profile.allowlist.length === 0) {
    return false;
  }
  const denied = profile.denylist.some((glob) => matchesGlob(host, glob));
  if (denied) {
    return false;
  }
  return profile.allowlist.some((glob) => matchesGlob(host, glob));
};

export const inspectInterceptedRequest = async (
  sdk: SDK,
  request: Request,
): Promise<void> => {
  if (!dbInitialized || !cachedConfig.monitorTraffic) {
    return;
  }

  const activeProfile = cachedProfiles.find(
    (p) => p.id === cachedConfig.activeProfileId,
  );
  if (activeProfile === undefined) {
    return;
  }

  const host = request.getHost();
  if (!isHostInProfileScope(host, activeProfile)) {
    return;
  }

  const now = Date.now();
  requestTimestamps.push(now);
  while (
    requestTimestamps.length > 0 &&
    (requestTimestamps[0] ?? 0) < now - 1000
  ) {
    requestTimestamps.shift();
  }

  const currentRps = requestTimestamps.length;
  trafficStats.currentRps = currentRps;
  if (currentRps > trafficStats.peakRps) {
    trafficStats.peakRps = currentRps;
  }
  trafficStats.totalInScopeRequests += 1;

  const reqs = activeProfile.testingRequirements;
  const violations: string[] = [];

  if (reqs.automatedTooling !== undefined) {
    const maxRps = reqs.automatedTooling === 0 ? 5 : reqs.automatedTooling;
    if (currentRps > maxRps) {
      trafficStats.rpsLimitExceededCount += 1;
      violations.push(
        `RPS limit exceeded (${String(currentRps)} req/s > allowed ${String(reqs.automatedTooling)} req/s)`,
      );
    }
  }

  if (reqs.requestHeader !== undefined && reqs.requestHeader.trim() !== "") {
    const resolvedHeader = cleanRequirementToken(
      interpolateResearcherVariables(
        reqs.requestHeader,
        cachedConfig.researcherUsername,
      ),
      "header",
    );
    const colonIdx = resolvedHeader.indexOf(":");
    const headerName =
      colonIdx !== -1
        ? resolvedHeader.slice(0, colonIdx).trim()
        : resolvedHeader.trim();
    const expectedVal =
      colonIdx !== -1 ? resolvedHeader.slice(colonIdx + 1).trim() : "";

    const presentValues = request.getHeader(headerName);
    const hasHeader =
      presentValues !== undefined &&
      presentValues.length > 0 &&
      (expectedVal === "" ||
        presentValues.some((v) =>
          v.toLowerCase().includes(expectedVal.toLowerCase()),
        ));

    if (!hasHeader) {
      trafficStats.missingHeaderCount += 1;
      violations.push(
        `Missing required header '${resolvedHeader}' on ${host}${request.getPath()}`,
      );
    }
  }

  if (reqs.userAgent !== undefined && reqs.userAgent.trim() !== "") {
    const resolvedUa = cleanRequirementToken(
      interpolateResearcherVariables(
        reqs.userAgent,
        cachedConfig.researcherUsername,
      ),
      "userAgent",
    );
    const uaValues = request.getHeader("User-Agent");
    const hasUa =
      uaValues !== undefined &&
      uaValues.some((v) => v.toLowerCase().includes(resolvedUa.toLowerCase()));

    if (!hasUa) {
      trafficStats.missingUserAgentCount += 1;
      violations.push(
        `Missing required User-Agent '${resolvedUa}' on ${host}${request.getPath()}`,
      );
    }
  }

  if (violations.length > 0) {
    const summary = violations.join(" | ");
    trafficStats.lastViolation = summary;

    if (cachedConfig.createFindingsOnViolation) {
      await sdk.findings.create({
        title: `[Scopey] RoE Requirement Violation on ${host}`,
        description: `Program: ${activeProfile.name}\nHost: ${host}\nPath: ${request.getPath()}\nViolations:\n- ${violations.join("\n- ")}`,
        reporter: "Scopey Compliance Monitor",
        request,
        dedupeKey: `scopey-roe-${activeProfile.id}-${host}-${violations[0] ?? "violation"}`,
      });
    }
  }
};
