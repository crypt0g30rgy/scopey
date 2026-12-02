import type {
  ProgramProfile,
  ScopeAsset,
  SecurityRequirementItem,
  TestingRequirements,
} from "./types";

export const interpolateResearcherVariables = (
  value: string,
  username: string,
): string => {
  const cleanUser = username.trim();
  if (cleanUser === "") {
    return value;
  }
  return value
    .replace(/\{\{\s*username\s*\}\}/gi, cleanUser)
    .replace(/\{\s*username\s*\}/gi, cleanUser)
    .replace(/<\s*username\s*>/gi, cleanUser)
    .replace(/\[\s*username\s*\]/gi, cleanUser)
    .replace(/<\s*your[-_\s]?intigriti[-_\s]?username\s*>/gi, cleanUser)
    .replace(/\{\s*intigriti[-_\s]?username\s*\}/gi, cleanUser);
};

export const cleanRequirementToken = (
  raw: string,
  kind: "userAgent" | "header",
): string => {
  let text = raw.trim();
  if (text === "") {
    return "";
  }

  if (kind === "userAgent") {
    text = text.replace(/^user-agent\s*:\s*/i, "").trim();

    const quotedMatch =
      text.match(/["'`]([^"'`]+)["'`]/) ??
      text.match(
        /(?:add|append|include|use|set)\s+([^\s"'`]+)\s+(?:to|in|as)\s+(?:your\s+|the\s+)?user[- ]?agent/i,
      );

    if (
      quotedMatch !== null &&
      quotedMatch[1] !== undefined &&
      /\b(?:add|append|include|set|your|user[- ]?agent)\b/i.test(text)
    ) {
      return quotedMatch[1].trim();
    }

    text = text
      .replace(/^(?:please\s+)?(?:add|append|include|use|set)\s+/i, "")
      .replace(/\s+(?:to|in|as)\s+(?:your\s+|the\s+)?user[- ]?agent.*$/i, "")
      .replace(/^["'`]+|["'`]+$/g, "")
      .trim();

    return text;
  }

  const quotedHeader = text.match(/["'`]([A-Za-z0-9_-]+\s*:\s*[^"'`]+)["'`]/);
  if (quotedHeader !== null && quotedHeader[1] !== undefined) {
    return quotedHeader[1].trim();
  }

  text = text
    .replace(/^(?:please\s+)?(?:add|append|include|use|set)\s+/i, "")
    .replace(/\s+(?:to|in|on)\s+(?:your\s+|all\s+|every\s+)?requests?.*$/i, "")
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();

  return text;
};

export const normalizeEndpointToGlob = (
  rawEndpoint: string,
  assetType?: string,
): string | undefined => {
  let cleaned = rawEndpoint.trim();
  if (cleaned === "") {
    return undefined;
  }

  if (
    assetType !== undefined &&
    (assetType.toLowerCase() === "android" ||
      assetType.toLowerCase() === "ios" ||
      assetType.toLowerCase() === "other")
  ) {
    if (!cleaned.includes(".") || cleaned.includes(" ")) {
      return undefined;
    }
  }

  cleaned = cleaned.replace(/^https?:\/\//i, "");
  cleaned = cleaned.replace(/^wss?:\/\//i, "");

  const slashIndex = cleaned.indexOf("/");
  if (slashIndex !== -1) {
    const cidrCandidate = cleaned.slice(slashIndex + 1);
    const isCidr =
      /^\d{1,2}$/.test(cidrCandidate) &&
      /^\d{1,3}(\.\d{1,3}){3}$/.test(cleaned.slice(0, slashIndex));
    if (!isCidr) {
      cleaned = cleaned.slice(0, slashIndex);
    }
  }

  const questionIndex = cleaned.indexOf("?");
  if (questionIndex !== -1) {
    cleaned = cleaned.slice(0, questionIndex);
  }

  const colonIndex = cleaned.indexOf(":");
  if (colonIndex !== -1) {
    cleaned = cleaned.slice(0, colonIndex);
  }

  cleaned = cleaned.trim().toLowerCase();

  if (
    cleaned === "" ||
    cleaned.includes(" ") ||
    (!cleaned.includes(".") && !cleaned.startsWith("*"))
  ) {
    return undefined;
  }

  if (!/^[*a-z0-9.-]+(\/\d{1,2})?$/.test(cleaned)) {
    return undefined;
  }

  return cleaned;
};

const buildHttpqlForHosts = (
  allowlist: string[],
  denylist: string[],
): string => {
  const allowParts = allowlist.slice(0, 8).map((glob) => {
    if (glob.includes("*")) {
      const clean = glob.replace(/^\*\./, "").replace(/\*/g, "");
      return `req.host.cont:"${clean}"`;
    }
    return `req.host.eq:"${glob}"`;
  });
  const denyParts = denylist.slice(0, 5).map((glob) => {
    if (glob.includes("*")) {
      const clean = glob.replace(/^\*\./, "").replace(/\*/g, "");
      return ` AND req.host.ncont:"${clean}"`;
    }
    return ` AND req.host.ne:"${glob}"`;
  });

  if (allowParts.length === 0) {
    return "";
  }

  const allowExpr =
    allowParts.length === 1
      ? (allowParts[0] ?? "")
      : `(${allowParts.join(" OR ")})`;
  return `${allowExpr}${denyParts.join("")}`;
};

export const buildSecurityRequirements = (
  testingReq: TestingRequirements,
  assets: ScopeAsset[],
  allowlist: string[],
  denylist: string[],
  username: string,
): SecurityRequirementItem[] => {
  const items: SecurityRequirementItem[] = [];
  const baseHttpql = buildHttpqlForHosts(allowlist, denylist);

  if (
    testingReq.requestHeader !== undefined &&
    testingReq.requestHeader.trim() !== ""
  ) {
    const resolvedHeader = cleanRequirementToken(
      interpolateResearcherVariables(testingReq.requestHeader, username),
      "header",
    );
    items.push({
      id: "req-custom-header",
      category: "Header / Auth",
      title: `Include Custom Header: ${resolvedHeader}`,
      description:
        "All in-scope requests must carry this program-mandated HTTP request header. Use 'Apply Match & Replace' to automatically inject it in Caido.",
      status: "todo",
      httpqlFilter: baseHttpql !== "" ? baseHttpql : undefined,
    });
  }

  if (
    testingReq.userAgent !== undefined &&
    testingReq.userAgent.trim() !== ""
  ) {
    const resolvedUa = cleanRequirementToken(
      interpolateResearcherVariables(testingReq.userAgent, username),
      "userAgent",
    );
    items.push({
      id: "req-user-agent",
      category: "Header / Auth",
      title: `Custom User-Agent: ${resolvedUa}`,
      description:
        "Program requires a specific User-Agent string or identifier on all testing traffic.",
      status: "todo",
      httpqlFilter: baseHttpql !== "" ? baseHttpql : undefined,
    });
  }

  if (testingReq.automatedTooling !== undefined) {
    if (testingReq.automatedTooling === 0) {
      items.push({
        id: "req-rate-limit",
        category: "Rate Limit",
        title: "Automated Tooling Prohibited (0 RPS)",
        description:
          "Automated scanners and high-rate fuzzing are strictly prohibited by the Rules of Engagement. Perform manual testing only.",
        status: "todo",
        httpqlFilter: undefined,
      });
    } else {
      items.push({
        id: "req-rate-limit",
        category: "Rate Limit",
        title: `Max Rate Limit: ${String(testingReq.automatedTooling)} req/sec (RPS)`,
        description: `Automated tooling and Automate payloads must be throttled to at most ${String(testingReq.automatedTooling)} requests per second.`,
        status: "todo",
        httpqlFilter: undefined,
      });
    }
  }

  if (testingReq.intigritiMe) {
    const emailUser = username.trim() !== "" ? username.trim() : "<username>";
    items.push({
      id: "req-intigriti-email",
      category: "Rules of Engagement",
      title: `Use ${emailUser}@intigriti.me for Account Registration`,
      description:
        "When registering test accounts on target assets, you must use your @intigriti.me email address.",
      status: "todo",
      httpqlFilter: undefined,
    });
  }

  if (denylist.length > 0) {
    items.push({
      id: "req-out-of-scope",
      category: "Scope Constraint",
      title: `Respect ${String(denylist.length)} Out-of-Scope Exclusion(s)`,
      description: `Excluded hosts: ${denylist.slice(0, 10).join(", ")}${denylist.length > 10 ? "..." : ""}`,
      status: "todo",
      httpqlFilter: undefined,
    });
  }

  const wildcardAssets = assets.filter(
    (a) => a.inScope && a.endpoint.includes("*"),
  );
  if (wildcardAssets.length > 0) {
    items.push({
      id: "req-subdomain-recon",
      category: "Testing Checklist",
      title: `Subdomain & Virtual Host Enumeration (${String(wildcardAssets.length)} wildcard asset(s))`,
      description: `Enumerate subdomains and discovered hosts in Caido HTTP History matching: ${wildcardAssets.map((a) => a.endpoint).join(", ")}`,
      status: "todo",
      httpqlFilter: baseHttpql !== "" ? baseHttpql : undefined,
    });
  }

  items.push({
    id: "req-authz-testing",
    category: "Testing Checklist",
    title: "Broken Access Control & IDOR Verification",
    description:
      "Test horizontal and vertical privilege escalation across authenticated endpoints (API routes, state-changing POST/PUT/DELETE requests).",
    status: "todo",
    httpqlFilter:
      baseHttpql !== ""
        ? `${baseHttpql} AND (req.method.eq:"POST" OR req.method.eq:"PUT" OR req.method.eq:"DELETE" OR req.path.cont:"/api")`
        : `req.method.eq:"POST" OR req.method.eq:"PUT" OR req.method.eq:"DELETE" OR req.path.cont:"/api"`,
  });

  items.push({
    id: "req-sensitive-data",
    category: "Testing Checklist",
    title: "Sensitive Data Exposure & Error Responses",
    description:
      "Inspect 4xx/5xx responses, stack traces, JS bundles, and API responses for leaked tokens, PII, or internal endpoints.",
    status: "todo",
    httpqlFilter:
      baseHttpql !== ""
        ? `${baseHttpql} AND resp.code.gte:400`
        : `resp.code.gte:400`,
  });

  return items;
};

type ParsedJsonObject = Record<string, unknown>;

const isRecord = (val: unknown): val is ParsedJsonObject => {
  return typeof val === "object" && val !== null && !Array.isArray(val);
};

const tryParseJsonInput = (
  rawText: string,
  fallbackName: string,
  username: string,
): ProgramProfile | undefined => {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return undefined;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return undefined;
  }

  if (!isRecord(parsed)) {
    return undefined;
  }

  if (isRecord(parsed.domains) || Array.isArray(parsed.domains)) {
    const programId =
      typeof parsed.id === "string" && parsed.id !== ""
        ? parsed.id
        : `manual-${String(Date.now())}`;
    const programName =
      typeof parsed.name === "string" && parsed.name !== ""
        ? parsed.name
        : fallbackName !== ""
          ? fallbackName
          : "Imported Program";
    const handle =
      typeof parsed.handle === "string" && parsed.handle !== ""
        ? parsed.handle
        : programName.toLowerCase().replace(/[^a-z0-9]+/g, "-");

    const domainList: unknown[] = Array.isArray(parsed.domains)
      ? parsed.domains
      : isRecord(parsed.domains) && Array.isArray(parsed.domains.content)
        ? parsed.domains.content
        : [];

    const assets: ScopeAsset[] = [];
    const allowSet = new Set<string>();
    const denySet = new Set<string>();

    domainList.forEach((item, idx) => {
      if (!isRecord(item)) {
        return;
      }
      const endpoint =
        typeof item.endpoint === "string" ? item.endpoint.trim() : "";
      if (endpoint === "") {
        return;
      }
      const tierValue =
        isRecord(item.tier) && typeof item.tier.value === "string"
          ? item.tier.value
          : typeof item.tier === "string"
            ? item.tier
            : "In Scope";
      const typeValue =
        isRecord(item.type) && typeof item.type.value === "string"
          ? item.type.value
          : typeof item.type === "string"
            ? item.type
            : "Url";
      const inScope = !tierValue.toLowerCase().includes("out of scope");
      const glob = normalizeEndpointToGlob(endpoint, typeValue);

      if (glob !== undefined) {
        if (inScope) {
          allowSet.add(glob);
        } else {
          denySet.add(glob);
        }
      }

      assets.push({
        id:
          typeof item.id === "string" && item.id !== ""
            ? item.id
            : `asset-${String(idx)}`,
        endpoint,
        normalizedGlob: glob,
        type: typeValue,
        tier: tierValue,
        inScope,
        description:
          typeof item.description === "string" ? item.description : "",
        skills: [],
      });
    });

    const roeContainer = isRecord(parsed.rulesOfEngagement)
      ? isRecord(parsed.rulesOfEngagement.content)
        ? parsed.rulesOfEngagement.content
        : parsed.rulesOfEngagement
      : undefined;

    const testReqRaw =
      roeContainer !== undefined && isRecord(roeContainer.testingRequirements)
        ? roeContainer.testingRequirements
        : isRecord(parsed.testingRequirements)
          ? parsed.testingRequirements
          : undefined;

    const testingRequirements: TestingRequirements = {
      intigritiMe:
        testReqRaw !== undefined && typeof testReqRaw.intigritiMe === "boolean"
          ? testReqRaw.intigritiMe
          : false,
      automatedTooling:
        testReqRaw !== undefined &&
        typeof testReqRaw.automatedTooling === "number"
          ? testReqRaw.automatedTooling
          : undefined,
      userAgent:
        testReqRaw !== undefined &&
        typeof testReqRaw.userAgent === "string" &&
        testReqRaw.userAgent.trim() !== ""
          ? testReqRaw.userAgent.trim()
          : undefined,
      requestHeader:
        testReqRaw !== undefined &&
        typeof testReqRaw.requestHeader === "string" &&
        testReqRaw.requestHeader.trim() !== ""
          ? testReqRaw.requestHeader.trim()
          : undefined,
      safeHarbour:
        roeContainer !== undefined &&
        typeof roeContainer.safeHarbour === "boolean"
          ? roeContainer.safeHarbour
          : false,
      roeDescription:
        roeContainer !== undefined &&
        typeof roeContainer.description === "string"
          ? roeContainer.description
          : "",
    };

    const allowlist = Array.from(allowSet);
    const denylist = Array.from(denySet);

    return {
      id: programId,
      source: "manual",
      name: programName,
      handle,
      url:
        isRecord(parsed.webLinks) && typeof parsed.webLinks.detail === "string"
          ? parsed.webLinks.detail
          : undefined,
      confidentiality:
        isRecord(parsed.confidentialityLevel) &&
        typeof parsed.confidentialityLevel.value === "string"
          ? parsed.confidentialityLevel.value
          : "Custom",
      status:
        isRecord(parsed.status) && typeof parsed.status.value === "string"
          ? parsed.status.value
          : "Active",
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
  }

  return undefined;
};

export const parseRawInputToProfile = (
  rawInput: string,
  customName: string,
  username: string,
): ProgramProfile => {
  const fromJson = tryParseJsonInput(rawInput, customName, username);
  if (fromJson !== undefined) {
    return fromJson;
  }

  const lines = rawInput.split(/\r?\n/);
  let currentSection: "in" | "out" = "in";

  const allowSet = new Set<string>();
  const denySet = new Set<string>();
  const assets: ScopeAsset[] = [];

  let extractedHeader: string | undefined = undefined;
  let extractedUserAgent: string | undefined = undefined;
  let extractedRps: number | undefined = undefined;
  let intigritiMe = false;
  let safeHarbour = false;

  if (/intigriti\.me/i.test(rawInput)) {
    intigritiMe = true;
  }
  if (/safe\s*harbou?r/i.test(rawInput)) {
    safeHarbour = true;
  }

  const rpsMatch =
    rawInput.match(
      /(\d+)\s*(?:requests?\s*(?:per|\/)\s*second|req(?:uests?)?\/s(?:ec)?|rps)/i,
    ) ??
    rawInput.match(
      /(?:rate\s*limit|automated\s*tooling|max\s*rps)\s*[:=-]?\s*(\d+)/i,
    );
  if (rpsMatch !== null && rpsMatch[1] !== undefined) {
    extractedRps = Number.parseInt(rpsMatch[1], 10);
  } else if (
    /no\s+automated\s+(?:scanning|tools|tooling)|automated\s+scanning\s+is\s+(?:not\s+allowed|prohibited|forbidden)/i.test(
      rawInput,
    )
  ) {
    extractedRps = 0;
  }

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (line === "") {
      return;
    }

    if (
      /^(?:#+\s*)?(?:out\s*[- ]?of\s*[- ]?scope|excluded|denylist|out\s+of\s+scope\s+assets)\b/i.test(
        line,
      )
    ) {
      currentSection = "out";
      return;
    }

    if (
      /^(?:#+\s*)?(?:in\s*[- ]?scope|allowlist|target\s+scope|bounty\s+scope)\b/i.test(
        line,
      )
    ) {
      currentSection = "in";
      return;
    }

    const uaMatch =
      line.match(/^user-agent\s*:\s*(.+)$/i) ??
      line.match(
        /(?:custom\s+)?user[- ]agent\s*(?:header|string)?\s*[:=-]\s*[`"']?([^`"'\n]+)[`"']?/i,
      );
    if (
      uaMatch !== null &&
      uaMatch[1] !== undefined &&
      extractedUserAgent === undefined
    ) {
      extractedUserAgent = uaMatch[1].trim();
      return;
    }

    const headerMatch =
      line.match(/^(X-[A-Za-z0-9_-]+\s*:\s*.+)$/i) ??
      line.match(
        /(?:request\s+header|custom\s+header)\s*[:=-]\s*[`"']?([A-Za-z0-9_-]+\s*:\s*[^`"'\n]+)[`"']?/i,
      ) ??
      line.match(/[`"'](X-[A-Za-z0-9_-]+\s*:\s*[^`"'\n]+)[`"']/i);
    if (
      headerMatch !== null &&
      headerMatch[1] !== undefined &&
      extractedHeader === undefined
    ) {
      extractedHeader = headerMatch[1].trim();
      return;
    }

    let lineIsOut = currentSection === "out";
    let tokenCandidate = line;

    if (
      tokenCandidate.startsWith("!") ||
      (tokenCandidate.startsWith("-") &&
        !/^-\s+/.test(tokenCandidate) &&
        tokenCandidate.includes("."))
    ) {
      lineIsOut = true;
      tokenCandidate = tokenCandidate.slice(1).trim();
    } else if (/^[-*+]\s+/.test(tokenCandidate)) {
      tokenCandidate = tokenCandidate.replace(/^[-*+]\s+/, "").trim();
    }

    if (/out\s+of\s+scope/i.test(tokenCandidate)) {
      lineIsOut = true;
    }

    const tokens = tokenCandidate.split(/[\s,|;\t]+/);
    tokens.forEach((rawToken) => {
      const cleanToken = rawToken.replace(/^[`"'([<]+|[`"')\]>,;]+$/g, "");
      if (
        cleanToken.includes("@") ||
        cleanToken.toLowerCase().endsWith("intigriti.me")
      ) {
        return;
      }

      const glob = normalizeEndpointToGlob(cleanToken);
      if (glob === undefined) {
        return;
      }

      const isWildcard = glob.includes("*");
      if (lineIsOut) {
        denySet.add(glob);
      } else {
        allowSet.add(glob);
      }

      const alreadyExists = assets.some(
        (a) => a.normalizedGlob === glob && a.inScope === !lineIsOut,
      );
      if (!alreadyExists) {
        assets.push({
          id: `manual-${String(index)}-${glob}`,
          endpoint: cleanToken,
          normalizedGlob: glob,
          type: isWildcard ? "Wildcard" : "Url",
          tier: lineIsOut ? "Out of scope" : "In Scope",
          inScope: !lineIsOut,
          description: line !== cleanToken ? line : "",
          skills: [],
        });
      }
    });
  });

  const allowlist = Array.from(allowSet);
  const denylist = Array.from(denySet);

  const resolvedName =
    customName.trim() !== ""
      ? customName.trim()
      : allowlist[0] !== undefined
        ? `Scope - ${allowlist[0].replace(/^\*\./, "")}`
        : "Custom Security Scope";

  const testingRequirements: TestingRequirements = {
    intigritiMe,
    automatedTooling: extractedRps,
    userAgent: extractedUserAgent,
    requestHeader: extractedHeader,
    safeHarbour,
    roeDescription: rawInput.trim(),
  };

  return {
    id: `manual-${String(Date.now())}`,
    source: "manual",
    name: resolvedName,
    handle: resolvedName.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    url: undefined,
    confidentiality: "Custom",
    status: "Active",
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
};
