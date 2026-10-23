import { fetch } from "caido:http";

import { buildSecurityRequirements, normalizeEndpointToGlob } from "./parser";
import type {
  IntigritiProgramSummary,
  ProgramProfile,
  Result,
  ScopeAsset,
  TestingRequirements,
} from "./types";

const INTIGRITI_API_BASE = "https://api.intigriti.com/external/researcher/v1";

type JsonObject = Record<string, unknown>;

const isRecord = (val: unknown): val is JsonObject => {
  return typeof val === "object" && val !== null && !Array.isArray(val);
};

const extractEnumValue = (val: unknown, fallback: string): string => {
  if (isRecord(val) && typeof val.value === "string" && val.value !== "") {
    return val.value;
  }
  return fallback;
};

export const fetchIntigritiPrograms = async (
  apiToken: string,
): Promise<Result<IntigritiProgramSummary[]>> => {
  const cleanToken = apiToken.trim();
  if (cleanToken === "") {
    return {
      kind: "Error",
      error: "Intigriti API token is empty. Configure it in Settings first.",
    };
  }

  try {
    const response = await fetch(`${INTIGRITI_API_BASE}/programs?limit=500`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      return {
        kind: "Error",
        error: `Intigriti API returned HTTP ${String(response.status)} (${response.statusText})`,
      };
    }

    const body = await response.json();
    if (!isRecord(body) || !Array.isArray(body.records)) {
      return {
        kind: "Error",
        error: "Unexpected response structure from Intigriti /v1/programs",
      };
    }

    const summaries: IntigritiProgramSummary[] = [];
    body.records.forEach((item) => {
      if (!isRecord(item)) {
        return;
      }
      const id = typeof item.id === "string" ? item.id : "";
      if (id === "") {
        return;
      }
      const handle = typeof item.handle === "string" ? item.handle : id;
      const name = typeof item.name === "string" ? item.name : handle;
      const status = extractEnumValue(item.status, "Unknown");
      const type = extractEnumValue(item.type, "Bug Bounty");
      const confidentialityLevel = extractEnumValue(
        item.confidentialityLevel,
        "Public",
      );

      let maxBounty = "N/A";
      if (
        isRecord(item.maxBounty) &&
        typeof item.maxBounty.value === "number" &&
        typeof item.maxBounty.currency === "string"
      ) {
        maxBounty = `${String(item.maxBounty.value)} ${item.maxBounty.currency}`;
      }

      const detailUrl =
        isRecord(item.webLinks) && typeof item.webLinks.detail === "string"
          ? item.webLinks.detail
          : `https://app.intigriti.com/researcher/programs/${handle}/${handle}/detail`;

      summaries.push({
        id,
        handle,
        name,
        status,
        type,
        confidentialityLevel,
        maxBounty,
        detailUrl,
      });
    });

    return { kind: "Ok", value: summaries };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to connect to Intigriti API";
    return { kind: "Error", error: message };
  }
};

export const fetchIntigritiProgramDetail = async (
  apiToken: string,
  programIdOrHandle: string,
  username: string,
): Promise<Result<ProgramProfile>> => {
  const cleanToken = apiToken.trim();
  if (cleanToken === "") {
    return {
      kind: "Error",
      error: "Intigriti API token is empty. Configure it in Settings first.",
    };
  }

  let targetId = programIdOrHandle.trim();
  if (targetId === "") {
    return { kind: "Error", error: "Program ID or handle is required." };
  }

  const guidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  if (!guidRegex.test(targetId)) {
    const listResult = await fetchIntigritiPrograms(cleanToken);
    if (listResult.kind === "Error") {
      return listResult;
    }
    const lowerSearch = targetId.toLowerCase();
    const matched = listResult.value.find(
      (p) =>
        p.handle.toLowerCase() === lowerSearch ||
        p.name.toLowerCase() === lowerSearch ||
        p.detailUrl.toLowerCase().includes(lowerSearch),
    );
    if (matched === undefined) {
      return {
        kind: "Error",
        error: `Could not find an Intigriti program matching '${targetId}'`,
      };
    }
    targetId = matched.id;
  }

  try {
    const response = await fetch(
      `${INTIGRITI_API_BASE}/programs/${encodeURIComponent(targetId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${cleanToken}`,
          Accept: "application/json",
        },
      },
    );

    if (!response.ok) {
      return {
        kind: "Error",
        error: `Intigriti API returned HTTP ${String(response.status)} (${response.statusText})`,
      };
    }

    const detail = await response.json();
    if (!isRecord(detail)) {
      return {
        kind: "Error",
        error: "Invalid program detail payload from Intigriti API",
      };
    }

    const id = typeof detail.id === "string" ? detail.id : targetId;
    const name =
      typeof detail.name === "string" ? detail.name : "Intigriti Program";
    const handle = typeof detail.handle === "string" ? detail.handle : id;
    const confidentiality = extractEnumValue(
      detail.confidentialityLevel,
      "Public",
    );
    const status = extractEnumValue(detail.status, "Open");
    const detailUrl =
      isRecord(detail.webLinks) && typeof detail.webLinks.detail === "string"
        ? detail.webLinks.detail
        : undefined;

    const domainRecords: unknown[] =
      isRecord(detail.domains) && Array.isArray(detail.domains.content)
        ? detail.domains.content
        : [];

    const assets: ScopeAsset[] = [];
    const allowSet = new Set<string>();
    const denySet = new Set<string>();

    domainRecords.forEach((rawDomain, idx) => {
      if (!isRecord(rawDomain)) {
        return;
      }
      const endpoint =
        typeof rawDomain.endpoint === "string" ? rawDomain.endpoint.trim() : "";
      if (endpoint === "") {
        return;
      }

      const assetId =
        typeof rawDomain.id === "string"
          ? rawDomain.id
          : `${id}-asset-${String(idx)}`;
      const typeName = extractEnumValue(rawDomain.type, "Url");
      const tierName = extractEnumValue(rawDomain.tier, "Core");
      const tierId =
        isRecord(rawDomain.tier) && typeof rawDomain.tier.id === "number"
          ? rawDomain.tier.id
          : 1;

      const inScope =
        tierId !== 5 && !tierName.toLowerCase().includes("out of scope");
      const glob = normalizeEndpointToGlob(endpoint, typeName);

      if (glob !== undefined) {
        if (inScope) {
          allowSet.add(glob);
        } else {
          denySet.add(glob);
        }
      }

      const skills: string[] = [];
      if (Array.isArray(rawDomain.requiredSkills)) {
        rawDomain.requiredSkills.forEach((s) => {
          if (isRecord(s) && typeof s.name === "string" && s.name !== "") {
            skills.push(s.name);
          }
        });
      }

      assets.push({
        id: assetId,
        endpoint,
        normalizedGlob: glob,
        type: typeName,
        tier: tierName,
        inScope,
        description:
          typeof rawDomain.description === "string"
            ? rawDomain.description
            : "",
        skills,
      });
    });

    const roeContent =
      isRecord(detail.rulesOfEngagement) &&
      isRecord(detail.rulesOfEngagement.content)
        ? detail.rulesOfEngagement.content
        : undefined;

    const testingReqRaw =
      roeContent !== undefined && isRecord(roeContent.testingRequirements)
        ? roeContent.testingRequirements
        : undefined;

    const testingRequirements: TestingRequirements = {
      intigritiMe:
        testingReqRaw !== undefined &&
        typeof testingReqRaw.intigritiMe === "boolean"
          ? testingReqRaw.intigritiMe
          : false,
      automatedTooling:
        testingReqRaw !== undefined &&
        typeof testingReqRaw.automatedTooling === "number"
          ? testingReqRaw.automatedTooling
          : undefined,
      userAgent:
        testingReqRaw !== undefined &&
        typeof testingReqRaw.userAgent === "string" &&
        testingReqRaw.userAgent.trim() !== ""
          ? testingReqRaw.userAgent.trim()
          : undefined,
      requestHeader:
        testingReqRaw !== undefined &&
        typeof testingReqRaw.requestHeader === "string" &&
        testingReqRaw.requestHeader.trim() !== ""
          ? testingReqRaw.requestHeader.trim()
          : undefined,
      safeHarbour:
        roeContent !== undefined && typeof roeContent.safeHarbour === "boolean"
          ? roeContent.safeHarbour
          : false,
      roeDescription:
        roeContent !== undefined && typeof roeContent.description === "string"
          ? roeContent.description
          : "",
    };

    const allowlist = Array.from(allowSet);
    const denylist = Array.from(denySet);

    const profile: ProgramProfile = {
      id,
      source: "intigriti",
      name,
      handle,
      url: detailUrl,
      confidentiality,
      status,
      allowlist,
      denylist,
      assets,
      testingRequirements,
      requirements: buildSecurityRequirements(
        testingRequirements,
        assets,
        allowlist,
        denylist,
        username,
      ),
      updatedAt: Date.now(),
    };

    return { kind: "Ok", value: profile };
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Failed to fetch program detail from Intigriti API";
    return { kind: "Error", error: message };
  }
};
