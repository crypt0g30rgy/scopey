import type { DefineAPI, SDK } from "caido:plugin";

import {
  fetchIntigritiProgramDetail,
  fetchIntigritiPrograms,
} from "./intigriti";
import {
  buildSecurityRequirements,
  interpolateResearcherVariables,
  parseRawInputToProfile,
} from "./parser";
import {
  deleteProfileStore,
  getConfigStore,
  getProfilesStore,
  getTrafficStatsStore,
  inspectInterceptedRequest,
  resetTrafficStatsStore,
  saveConfigStore,
  updateRequirementStatusStore,
  upsertProfileStore,
} from "./store";
import type {
  IntigritiProgramSummary,
  PluginConfig,
  ProgramProfile,
  RequirementStatus,
  Result,
  ScopeAsset,
  SecurityRequirementItem,
  TestingRequirements,
  TrafficStats,
} from "./types";

export type {
  IntigritiProgramSummary,
  PluginConfig,
  ProgramProfile,
  RequirementStatus,
  Result,
  ScopeAsset,
  SecurityRequirementItem,
  TestingRequirements,
  TrafficStats,
};

const getConfig = async (sdk: SDK): Promise<Result<PluginConfig>> => {
  const config = await getConfigStore(sdk);
  return { kind: "Ok", value: config };
};

const saveConfig = async (
  sdk: SDK,
  config: PluginConfig,
): Promise<Result<PluginConfig>> => {
  const saved = await saveConfigStore(sdk, config);
  return { kind: "Ok", value: saved };
};

const getProfiles = async (sdk: SDK): Promise<Result<ProgramProfile[]>> => {
  const profiles = await getProfilesStore(sdk);
  return { kind: "Ok", value: profiles };
};

const setActiveProfile = async (
  sdk: SDK,
  profileId: string | undefined,
): Promise<Result<PluginConfig>> => {
  const current = await getConfigStore(sdk);
  const updated = await saveConfigStore(sdk, {
    ...current,
    activeProfileId: profileId,
  });
  resetTrafficStatsStore();
  return { kind: "Ok", value: updated };
};

const deleteProfile = async (
  sdk: SDK,
  profileId: string,
): Promise<Result<boolean>> => {
  const deleted = await deleteProfileStore(sdk, profileId);
  return { kind: "Ok", value: deleted };
};

export type ManualScopeOverrides = {
  name: string;
  rawInput: string;
  requestHeader?: string;
  userAgent?: string;
  automatedTooling?: number;
  intigritiMe?: boolean;
  safeHarbour?: boolean;
};

const parseAndSaveManualScope = async (
  sdk: SDK,
  input: ManualScopeOverrides,
): Promise<Result<ProgramProfile>> => {
  if (input.rawInput.trim() === "" && input.name.trim() === "") {
    return {
      kind: "Error",
      error: "Please provide scope text/JSON or a program name.",
    };
  }

  const config = await getConfigStore(sdk);
  const parsed = parseRawInputToProfile(
    input.rawInput,
    input.name,
    config.researcherUsername,
  );

  const mergedTesting: TestingRequirements = {
    intigritiMe:
      input.intigritiMe !== undefined
        ? input.intigritiMe
        : parsed.testingRequirements.intigritiMe,
    automatedTooling:
      input.automatedTooling !== undefined
        ? input.automatedTooling
        : parsed.testingRequirements.automatedTooling,
    userAgent:
      input.userAgent !== undefined && input.userAgent.trim() !== ""
        ? input.userAgent.trim()
        : parsed.testingRequirements.userAgent,
    requestHeader:
      input.requestHeader !== undefined && input.requestHeader.trim() !== ""
        ? input.requestHeader.trim()
        : parsed.testingRequirements.requestHeader,
    safeHarbour:
      input.safeHarbour !== undefined
        ? input.safeHarbour
        : parsed.testingRequirements.safeHarbour,
    roeDescription: parsed.testingRequirements.roeDescription,
  };

  const finalProfile: ProgramProfile = {
    ...parsed,
    testingRequirements: mergedTesting,
    requirements: buildSecurityRequirements(
      mergedTesting,
      parsed.assets,
      parsed.allowlist,
      parsed.denylist,
      config.researcherUsername,
    ),
    updatedAt: Date.now(),
  };

  const saved = await upsertProfileStore(sdk, finalProfile);
  await saveConfigStore(sdk, {
    ...config,
    activeProfileId: saved.id,
  });

  return { kind: "Ok", value: saved };
};

const saveProfile = async (
  sdk: SDK,
  profile: ProgramProfile,
): Promise<Result<ProgramProfile>> => {
  const updated: ProgramProfile = {
    ...profile,
    updatedAt: Date.now(),
  };
  const saved = await upsertProfileStore(sdk, updated);
  return { kind: "Ok", value: saved };
};

const updateRequirementStatus = async (
  sdk: SDK,
  profileId: string,
  requirementId: string,
  status: RequirementStatus,
): Promise<Result<ProgramProfile>> => {
  const updated = await updateRequirementStatusStore(
    sdk,
    profileId,
    requirementId,
    status,
  );
  if (updated === undefined) {
    return { kind: "Error", error: "Profile not found" };
  }
  return { kind: "Ok", value: updated };
};

const listIntigritiPrograms = async (
  sdk: SDK,
  tokenOverride?: string,
): Promise<Result<IntigritiProgramSummary[]>> => {
  const config = await getConfigStore(sdk);
  const token =
    tokenOverride !== undefined && tokenOverride.trim() !== ""
      ? tokenOverride.trim()
      : config.intigritiToken;
  return fetchIntigritiPrograms(token);
};

const importIntigritiProgram = async (
  sdk: SDK,
  programIdOrHandle: string,
  tokenOverride?: string,
): Promise<Result<ProgramProfile>> => {
  const config = await getConfigStore(sdk);
  const token =
    tokenOverride !== undefined && tokenOverride.trim() !== ""
      ? tokenOverride.trim()
      : config.intigritiToken;

  const result = await fetchIntigritiProgramDetail(
    token,
    programIdOrHandle,
    config.researcherUsername,
  );
  if (result.kind === "Error") {
    return result;
  }

  const saved = await upsertProfileStore(sdk, result.value);
  await saveConfigStore(sdk, {
    ...config,
    activeProfileId: saved.id,
  });

  return { kind: "Ok", value: saved };
};

const getTrafficStats = (): Result<TrafficStats> => {
  return { kind: "Ok", value: getTrafficStatsStore() };
};

const resetTrafficStats = (): Result<TrafficStats> => {
  return { kind: "Ok", value: resetTrafficStatsStore() };
};

const resolveTemplateValue = async (
  sdk: SDK,
  rawValue: string,
): Promise<Result<string>> => {
  const config = await getConfigStore(sdk);
  return {
    kind: "Ok",
    value: interpolateResearcherVariables(rawValue, config.researcherUsername),
  };
};

export type API = DefineAPI<{
  getConfig: typeof getConfig;
  saveConfig: typeof saveConfig;
  getProfiles: typeof getProfiles;
  setActiveProfile: typeof setActiveProfile;
  deleteProfile: typeof deleteProfile;
  parseAndSaveManualScope: typeof parseAndSaveManualScope;
  saveProfile: typeof saveProfile;
  updateRequirementStatus: typeof updateRequirementStatus;
  listIntigritiPrograms: typeof listIntigritiPrograms;
  importIntigritiProgram: typeof importIntigritiProgram;
  getTrafficStats: typeof getTrafficStats;
  resetTrafficStats: typeof resetTrafficStats;
  resolveTemplateValue: typeof resolveTemplateValue;
}>;

export function init(sdk: SDK<API>) {
  sdk.api.register("getConfig", getConfig);
  sdk.api.register("saveConfig", saveConfig);
  sdk.api.register("getProfiles", getProfiles);
  sdk.api.register("setActiveProfile", setActiveProfile);
  sdk.api.register("deleteProfile", deleteProfile);
  sdk.api.register("parseAndSaveManualScope", parseAndSaveManualScope);
  sdk.api.register("saveProfile", saveProfile);
  sdk.api.register("updateRequirementStatus", updateRequirementStatus);
  sdk.api.register("listIntigritiPrograms", listIntigritiPrograms);
  sdk.api.register("importIntigritiProgram", importIntigritiProgram);
  sdk.api.register("getTrafficStats", getTrafficStats);
  sdk.api.register("resetTrafficStats", resetTrafficStats);
  sdk.api.register("resolveTemplateValue", resolveTemplateValue);

  void getConfigStore(sdk);

  sdk.events.onInterceptRequest(async (eventSdk, request) => {
    await inspectInterceptedRequest(eventSdk, request);
  });
}
