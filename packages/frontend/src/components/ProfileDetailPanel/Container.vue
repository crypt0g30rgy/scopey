<script setup lang="ts">
import type {
  PluginConfig,
  ProgramProfile,
  RequirementStatus,
  SecurityRequirementItem,
  TrafficStats,
} from "backend";
import Button from "primevue/button";
import Card from "primevue/card";
import Checkbox from "primevue/checkbox";
import Column from "primevue/column";
import DataTable from "primevue/datatable";
import InputNumber from "primevue/inputnumber";
import InputText from "primevue/inputtext";
import Textarea from "primevue/textarea";
import { computed, ref, watch } from "vue";

import { useSDK } from "@/plugins/sdk";

const props = defineProps<{
  profile: ProgramProfile;
  config: PluginConfig;
  stats: TrafficStats;
}>();

const emit = defineEmits<{
  profileUpdated: [profile: ProgramProfile];
  statsReset: [];
  syncRequested: [];
}>();

const sdk = useSDK();

const detailTab = ref<"scope" | "requirements" | "roe">("scope");

const newAllowGlob = ref("");
const newDenyGlob = ref("");

const editHeader = ref(props.profile.testingRequirements.requestHeader ?? "");
const editUserAgent = ref(props.profile.testingRequirements.userAgent ?? "");
const editRps = ref<number | undefined>(
  props.profile.testingRequirements.automatedTooling,
);
const editIntigritiMe = ref(props.profile.testingRequirements.intigritiMe);
const editSafeHarbour = ref(props.profile.testingRequirements.safeHarbour);

const newReqCategory = ref("Testing Checklist");
const newReqTitle = ref("");
const newReqDescription = ref("");
const newReqHttpql = ref("");

watch(
  () => props.profile,
  (next) => {
    editHeader.value = next.testingRequirements.requestHeader ?? "";
    editUserAgent.value = next.testingRequirements.userAgent ?? "";
    editRps.value = next.testingRequirements.automatedTooling;
    editIntigritiMe.value = next.testingRequirements.intigritiMe;
    editSafeHarbour.value = next.testingRequirements.safeHarbour;
  },
);

const interpolateValue = (raw: string | undefined): string => {
  if (raw === undefined || raw.trim() === "") {
    return "";
  }
  const user = props.config.researcherUsername.trim();
  if (user === "") {
    return raw;
  }
  return raw
    .replace(/\{\{\s*username\s*\}\}/gi, user)
    .replace(/\{\s*username\s*\}/gi, user)
    .replace(/<\s*username\s*>/gi, user)
    .replace(/\[\s*username\s*\]/gi, user)
    .replace(/<\s*your[-_\s]?intigriti[-_\s]?username\s*>/gi, user)
    .replace(/\{\s*intigriti[-_\s]?username\s*\}/gi, user);
};

const cleanRequirementValue = (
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

    return text
      .replace(/^(?:please\s+)?(?:add|append|include|use|set)\s+/i, "")
      .replace(/\s+(?:to|in|as)\s+(?:your\s+|the\s+)?user[- ]?agent.*$/i, "")
      .replace(/^["'`]+|["'`]+$/g, "")
      .trim();
  }

  const quotedHeader = text.match(/["'`]([A-Za-z0-9_-]+\s*:\s*[^"'`]+)["'`]/);
  if (quotedHeader !== null && quotedHeader[1] !== undefined) {
    return quotedHeader[1].trim();
  }

  return text
    .replace(/^(?:please\s+)?(?:add|append|include|use|set)\s+/i, "")
    .replace(/\s+(?:to|in|on)\s+(?:your\s+|all\s+|every\s+)?requests?.*$/i, "")
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
};

const resolvedHeader = computed(() =>
  cleanRequirementValue(
    interpolateValue(props.profile.testingRequirements.requestHeader),
    "header",
  ),
);

const resolvedUserAgent = computed(() =>
  cleanRequirementValue(
    interpolateValue(props.profile.testingRequirements.userAgent),
    "userAgent",
  ),
);

const researcherEmail = computed(() => {
  const user = props.config.researcherUsername.trim();
  return user !== "" ? `${user}@intigriti.me` : "<username>@intigriti.me";
});

const buildScopeHttpql = (allowlist: string[], denylist: string[]): string => {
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

const copyToClipboard = async (text: string, label: string) => {
  await navigator.clipboard.writeText(text);
  sdk.window.showToast(`Copied ${label} to clipboard`, { variant: "info" });
};

const handlePushScopeToCaido = async () => {
  const scopeName = `[Scopey] ${props.profile.name}`;
  const existingScopes = sdk.scopes.getScopes();
  const existing = existingScopes.find(
    (s) => s.name === scopeName || s.name === props.profile.name,
  );

  if (existing !== undefined) {
    const updated = await sdk.scopes.updateScope(existing.id, {
      name: scopeName,
      allowlist: props.profile.allowlist,
      denylist: props.profile.denylist,
    });
    if (updated !== undefined) {
      sdk.window.showToast(
        `Updated Caido Scope '${scopeName}' (${String(props.profile.allowlist.length)} in, ${String(props.profile.denylist.length)} out)`,
        { variant: "success" },
      );
    }
    return;
  }

  const created = await sdk.scopes.createScope({
    name: scopeName,
    allowlist: props.profile.allowlist,
    denylist: props.profile.denylist,
  });

  if (created !== undefined) {
    sdk.window.showToast(
      `Created Caido Scope '${scopeName}' (${String(props.profile.allowlist.length)} in, ${String(props.profile.denylist.length)} out)`,
      { variant: "success" },
    );
  } else {
    sdk.window.showToast("Failed to create Caido scope", { variant: "error" });
  }
};

const parseHeaderPair = (
  rawHeader: string,
  fallbackName: string,
): { name: string; value: string } => {
  const colonIdx = rawHeader.indexOf(":");
  if (colonIdx !== -1) {
    const name = rawHeader.slice(0, colonIdx).trim();
    const value = rawHeader.slice(colonIdx + 1).trim();
    return {
      name: name !== "" ? name : fallbackName,
      value,
    };
  }
  return {
    name: fallbackName,
    value: rawHeader.trim(),
  };
};

const upsertHeaderMatchReplaceRule = async (options: {
  collectionId: string;
  ruleName: string;
  headerName: string;
  headerValue: string;
  operationKind: "OperationHeaderAdd" | "OperationHeaderUpdate";
  query: string;
}) => {
  const section = {
    kind: "SectionRequestHeader" as const,
    operation: {
      kind: options.operationKind,
      matcher: {
        kind: "MatcherName" as const,
        name: options.headerName,
      },
      replacer: {
        kind: "ReplacerTerm" as const,
        term: options.headerValue,
      },
    },
  };

  const sources = [
    "INTERCEPT" as const,
    "REPLAY" as const,
    "AUTOMATE" as const,
  ];

  const existingRule = sdk.matchReplace
    .getRules()
    .find(
      (r) =>
        r.collectionId === options.collectionId && r.name === options.ruleName,
    );

  if (existingRule !== undefined) {
    const updated = await sdk.matchReplace.updateRule(existingRule.id, {
      name: options.ruleName,
      query: options.query,
      section,
      sources,
    });
    if (!updated.isEnabled) {
      await sdk.matchReplace.toggleRule(updated.id, true);
    }
    return updated;
  }

  const created = await sdk.matchReplace.createRule({
    name: options.ruleName,
    query: options.query,
    section,
    collectionId: options.collectionId,
    sources,
  });
  await sdk.matchReplace.toggleRule(created.id, true);
  return created;
};

const upsertUserAgentAppendRule = async (options: {
  collectionId: string;
  ruleName: string;
  uaToken: string;
  query: string;
}) => {
  const isFullUaString = /^Mozilla\/\d/i.test(options.uaToken);

  const section = isFullUaString
    ? {
        kind: "SectionRequestHeader" as const,
        operation: {
          kind: "OperationHeaderUpdate" as const,
          matcher: {
            kind: "MatcherName" as const,
            name: "User-Agent",
          },
          replacer: {
            kind: "ReplacerTerm" as const,
            term: options.uaToken,
          },
        },
      }
    : {
        kind: "SectionRequestHeader" as const,
        operation: {
          kind: "OperationHeaderRaw" as const,
          matcher: {
            kind: "MatcherRawRegex" as const,
            regex: "^User-Agent:\\s*([^\\r\\n]*)$",
          },
          replacer: {
            kind: "ReplacerTerm" as const,
            term: `User-Agent: $1 ${options.uaToken}`,
          },
        },
      };

  const sources = [
    "INTERCEPT" as const,
    "REPLAY" as const,
    "AUTOMATE" as const,
  ];

  const existingRule = sdk.matchReplace
    .getRules()
    .find(
      (r) =>
        r.collectionId === options.collectionId && r.name === options.ruleName,
    );

  if (existingRule !== undefined) {
    const updated = await sdk.matchReplace.updateRule(existingRule.id, {
      name: options.ruleName,
      query: options.query,
      section,
      sources,
    });
    if (!updated.isEnabled) {
      await sdk.matchReplace.toggleRule(updated.id, true);
    }
    return updated;
  }

  const created = await sdk.matchReplace.createRule({
    name: options.ruleName,
    query: options.query,
    section,
    collectionId: options.collectionId,
    sources,
  });
  await sdk.matchReplace.toggleRule(created.id, true);
  return created;
};

const handleApplyMatchReplace = async () => {
  const headerToApply = resolvedHeader.value.trim();
  const uaToApply = resolvedUserAgent.value.trim();

  if (headerToApply === "" && uaToApply === "") {
    sdk.window.showToast(
      "No custom Request Header or User-Agent configured on this profile",
      { variant: "warning" },
    );
    return;
  }

  const collectionName = `Scopey - ${props.profile.name}`;
  const collections = sdk.matchReplace.getCollections();
  let collection = collections.find((c) => c.name === collectionName);
  if (collection === undefined) {
    collection = await sdk.matchReplace.createCollection({
      name: collectionName,
    });
  }

  const query = buildScopeHttpql(
    props.profile.allowlist,
    props.profile.denylist,
  );
  let createdCount = 0;

  if (headerToApply !== "") {
    const parsedHeader = parseHeaderPair(headerToApply, "X-Intigriti-Username");
    await upsertHeaderMatchReplaceRule({
      collectionId: collection.id,
      ruleName: `[${props.profile.handle}] Custom Header (${parsedHeader.name})`,
      headerName: parsedHeader.name,
      headerValue: parsedHeader.value,
      operationKind: "OperationHeaderAdd",
      query,
    });
    createdCount += 1;
    await sdk.backend.updateRequirementStatus(
      props.profile.id,
      "req-custom-header",
      "enforced",
    );
  }

  if (uaToApply !== "") {
    await upsertUserAgentAppendRule({
      collectionId: collection.id,
      ruleName: `[${props.profile.handle}] User-Agent`,
      uaToken: uaToApply,
      query,
    });
    createdCount += 1;
    const updatedRes = await sdk.backend.updateRequirementStatus(
      props.profile.id,
      "req-user-agent",
      "enforced",
    );
    if (updatedRes.kind === "Ok") {
      emit("profileUpdated", updatedRes.value);
    }
  }

  const refreshed = await sdk.backend.getProfiles();
  if (refreshed.kind === "Ok") {
    const match = refreshed.value.find((p) => p.id === props.profile.id);
    if (match !== undefined) {
      emit("profileUpdated", match);
    }
  }

  sdk.window.showToast(
    `Enabled ${String(createdCount)} Match & Replace rule(s) in '${collectionName}'`,
    { variant: "success" },
  );
};

const handleCreateFilterPreset = async (
  name: string,
  aliasSuffix: string,
  query: string,
) => {
  if (query.trim() === "") {
    sdk.window.showToast("HTTPQL query is empty", { variant: "warning" });
    return;
  }

  const cleanHandle = props.profile.handle
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "-")
    .slice(0, 20);
  const alias = `scopey-${cleanHandle}-${aliasSuffix}`
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "-");

  const existing = sdk.filters.getAll().find((f) => f.alias === alias);
  if (existing !== undefined) {
    await sdk.filters.update(existing.id, {
      name,
      alias,
      query,
    });
    sdk.window.showToast(`Updated Caido Filter preset '${alias}'`, {
      variant: "success",
    });
    return;
  }

  await sdk.filters.create({
    name,
    alias,
    query,
  });
  sdk.window.showToast(`Created Caido Filter preset 'preset:${alias}'`, {
    variant: "success",
  });
};

const handleSaveRequirementsEdits = async () => {
  const updatedProfile: ProgramProfile = {
    ...props.profile,
    testingRequirements: {
      ...props.profile.testingRequirements,
      requestHeader:
        editHeader.value.trim() !== "" ? editHeader.value.trim() : undefined,
      userAgent:
        editUserAgent.value.trim() !== ""
          ? editUserAgent.value.trim()
          : undefined,
      automatedTooling: editRps.value,
      intigritiMe: editIntigritiMe.value,
      safeHarbour: editSafeHarbour.value,
    },
  };

  const res = await sdk.backend.saveProfile(updatedProfile);
  if (res.kind === "Error") {
    sdk.window.showToast(res.error, { variant: "error" });
    return;
  }

  emit("profileUpdated", res.value);
  sdk.window.showToast("Saved testing requirements", { variant: "success" });
};

const handleAddAllowGlob = async () => {
  const glob = newAllowGlob.value.trim().toLowerCase();
  if (glob === "") {
    return;
  }
  if (props.profile.allowlist.includes(glob)) {
    newAllowGlob.value = "";
    return;
  }
  const updated: ProgramProfile = {
    ...props.profile,
    allowlist: [...props.profile.allowlist, glob],
  };
  const res = await sdk.backend.saveProfile(updated);
  if (res.kind === "Ok") {
    newAllowGlob.value = "";
    emit("profileUpdated", res.value);
  }
};

const handleRemoveAllowGlob = async (glob: string) => {
  const updated: ProgramProfile = {
    ...props.profile,
    allowlist: props.profile.allowlist.filter((g) => g !== glob),
  };
  const res = await sdk.backend.saveProfile(updated);
  if (res.kind === "Ok") {
    emit("profileUpdated", res.value);
  }
};

const handleAddDenyGlob = async () => {
  const glob = newDenyGlob.value.trim().toLowerCase();
  if (glob === "") {
    return;
  }
  if (props.profile.denylist.includes(glob)) {
    newDenyGlob.value = "";
    return;
  }
  const updated: ProgramProfile = {
    ...props.profile,
    denylist: [...props.profile.denylist, glob],
  };
  const res = await sdk.backend.saveProfile(updated);
  if (res.kind === "Ok") {
    newDenyGlob.value = "";
    emit("profileUpdated", res.value);
  }
};

const handleRemoveDenyGlob = async (glob: string) => {
  const updated: ProgramProfile = {
    ...props.profile,
    denylist: props.profile.denylist.filter((g) => g !== glob),
  };
  const res = await sdk.backend.saveProfile(updated);
  if (res.kind === "Ok") {
    emit("profileUpdated", res.value);
  }
};

const cycleRequirementStatus = async (req: SecurityRequirementItem) => {
  const order: RequirementStatus[] = [
    "todo",
    "enforced",
    "verified",
    "skipped",
  ];
  const idx = order.indexOf(req.status);
  const nextStatus = order[(idx + 1) % order.length] ?? "todo";

  const res = await sdk.backend.updateRequirementStatus(
    props.profile.id,
    req.id,
    nextStatus,
  );
  if (res.kind === "Ok") {
    emit("profileUpdated", res.value);
  }
};

const handleAddCustomRequirement = async () => {
  if (newReqTitle.value.trim() === "") {
    sdk.window.showToast("Requirement title is required", {
      variant: "warning",
    });
    return;
  }

  const newItem: SecurityRequirementItem = {
    id: `custom-${String(Date.now())}`,
    category:
      newReqCategory.value.trim() !== "" ? newReqCategory.value : "Custom",
    title: newReqTitle.value.trim(),
    description: newReqDescription.value.trim(),
    status: "todo",
    httpqlFilter:
      newReqHttpql.value.trim() !== "" ? newReqHttpql.value.trim() : undefined,
  };

  const updated: ProgramProfile = {
    ...props.profile,
    requirements: [...props.profile.requirements, newItem],
  };
  const res = await sdk.backend.saveProfile(updated);
  if (res.kind === "Ok") {
    newReqTitle.value = "";
    newReqDescription.value = "";
    newReqHttpql.value = "";
    emit("profileUpdated", res.value);
    sdk.window.showToast("Added security testing requirement", {
      variant: "success",
    });
  }
};

const handleDeleteRequirement = async (reqId: string) => {
  const updated: ProgramProfile = {
    ...props.profile,
    requirements: props.profile.requirements.filter((r) => r.id !== reqId),
  };
  const res = await sdk.backend.saveProfile(updated);
  if (res.kind === "Ok") {
    emit("profileUpdated", res.value);
  }
};
</script>

<template>
  <Card
    class="h-full border border-surface-700"
    :pt="{
      body: { class: 'h-full p-4' },
      content: { class: 'h-full flex flex-col gap-3 overflow-hidden' },
    }"
  >
    <template #content>
      <div
        class="flex flex-wrap items-center justify-between gap-2 border-b border-surface-700 pb-3"
      >
        <div class="flex flex-col gap-1">
          <div class="flex items-center gap-2">
            <span class="text-base font-bold text-surface-100">
              {{ profile.name }}
            </span>
            <span
              class="text-xs px-2 py-0.5 rounded bg-surface-700 text-surface-200 font-mono"
            >
              {{
                profile.source === "intigriti"
                  ? "Intigriti API"
                  : "Manual / Paste"
              }}
            </span>
            <span
              class="text-xs px-2 py-0.5 rounded bg-surface-700 text-surface-200 font-mono"
            >
              Status: {{ profile.status }}
            </span>
            <span
              v-if="profile.testingRequirements.safeHarbour"
              class="text-xs px-2 py-0.5 rounded bg-surface-700 text-surface-200"
            >
              <i class="fas fa-shield-alt mr-1" />Safe Harbour
            </span>
          </div>
          <div class="text-xs text-surface-400 flex items-center gap-3">
            <span
              >Handle:
              <strong class="font-mono">{{ profile.handle }}</strong></span
            >
            <span
              >In Scope: <strong>{{ profile.allowlist.length }}</strong></span
            >
            <span
              >Out of Scope:
              <strong>{{ profile.denylist.length }}</strong></span
            >
            <span
              >Requirements:
              <strong>{{ profile.requirements.length }}</strong></span
            >
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <Button
            v-if="profile.source === 'intigriti'"
            label="Sync Program Now"
            icon="fas fa-sync"
            size="small"
            severity="secondary"
            @click="emit('syncRequested')"
          />
          <Button
            label="Push Scope to Caido"
            icon="fas fa-crosshairs"
            size="small"
            @click="handlePushScopeToCaido"
          />
          <Button
            label="Apply Header &amp; UA (Match &amp; Replace)"
            icon="fas fa-exchange-alt"
            size="small"
            severity="secondary"
            @click="handleApplyMatchReplace"
          />
          <Button
            label="Create Scope Filter"
            icon="fas fa-filter"
            size="small"
            severity="secondary"
            @click="
              handleCreateFilterPreset(
                `[Scopey] ${profile.name}`,
                'scope',
                buildScopeHttpql(profile.allowlist, profile.denylist),
              )
            "
          />
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-4 gap-2">
        <div
          class="p-2.5 rounded bg-surface-800 border border-surface-700 flex flex-col justify-between gap-1"
        >
          <div
            class="flex items-center justify-between text-xs text-surface-400"
          >
            <span
              ><i class="fas fa-tachometer-alt mr-1" />Rate Limit (RPS)</span
            >
            <span class="font-mono">
              Live: {{ stats.currentRps }} rps (Peak: {{ stats.peakRps }})
            </span>
          </div>
          <div class="text-xs font-semibold text-surface-100 font-mono">
            <span
              v-if="profile.testingRequirements.automatedTooling === undefined"
            >
              Not Specified
            </span>
            <span
              v-else-if="profile.testingRequirements.automatedTooling === 0"
            >
              0 RPS (No Automated Scanning)
            </span>
            <span v-else>
              Max {{ profile.testingRequirements.automatedTooling }} req/sec
            </span>
          </div>
          <div
            class="text-xs text-surface-400 flex items-center justify-between"
          >
            <span>In-Scope Reqs: {{ stats.totalInScopeRequests }}</span>
            <span
              v-if="stats.rpsLimitExceededCount > 0"
              class="text-surface-200 font-semibold"
            >
              RPS Alerts: {{ stats.rpsLimitExceededCount }}
            </span>
          </div>
        </div>

        <div
          class="p-2.5 rounded bg-surface-800 border border-surface-700 flex flex-col justify-between gap-1"
        >
          <div
            class="flex items-center justify-between text-xs text-surface-400"
          >
            <span><i class="fas fa-heading mr-1" />Required Header</span>
            <Button
              v-if="resolvedHeader !== ''"
              icon="fas fa-copy"
              size="small"
              text
              @click="copyToClipboard(resolvedHeader, 'Request Header')"
            />
          </div>
          <div
            class="text-xs font-mono text-surface-100 truncate"
            :title="resolvedHeader"
          >
            {{ resolvedHeader !== "" ? resolvedHeader : "None required" }}
          </div>
          <div class="text-xs text-surface-400">
            Missing on traffic: {{ stats.missingHeaderCount }}
          </div>
        </div>

        <div
          class="p-2.5 rounded bg-surface-800 border border-surface-700 flex flex-col justify-between gap-1"
        >
          <div
            class="flex items-center justify-between text-xs text-surface-400"
          >
            <span><i class="fas fa-id-badge mr-1" />Required User-Agent</span>
            <Button
              v-if="resolvedUserAgent !== ''"
              icon="fas fa-copy"
              size="small"
              text
              @click="copyToClipboard(resolvedUserAgent, 'User-Agent')"
            />
          </div>
          <div
            class="text-xs font-mono text-surface-100 truncate"
            :title="resolvedUserAgent"
          >
            {{ resolvedUserAgent !== "" ? resolvedUserAgent : "None required" }}
          </div>
          <div class="text-xs text-surface-400">
            Missing on traffic: {{ stats.missingUserAgentCount }}
          </div>
        </div>

        <div
          class="p-2.5 rounded bg-surface-800 border border-surface-700 flex flex-col justify-between gap-1"
        >
          <div
            class="flex items-center justify-between text-xs text-surface-400"
          >
            <span><i class="fas fa-envelope mr-1" />Intigriti Test Email</span>
            <Button
              icon="fas fa-copy"
              size="small"
              text
              @click="copyToClipboard(researcherEmail, 'Researcher Email')"
            />
          </div>
          <div class="text-xs font-mono text-surface-100 truncate">
            {{ researcherEmail }}
          </div>
          <div
            class="text-xs text-surface-400 flex items-center justify-between"
          >
            <span>
              {{
                profile.testingRequirements.intigritiMe
                  ? "Required by RoE"
                  : "Optional"
              }}
            </span>
            <button
              class="underline text-xs text-surface-300 cursor-pointer bg-transparent border-0"
              @click="emit('statsReset')"
            >
              Reset Stats
            </button>
          </div>
        </div>
      </div>

      <div class="flex items-center gap-2 border-b border-surface-700 pb-2">
        <Button
          :label="`Scope & Assets (${profile.assets.length})`"
          icon="fas fa-globe"
          size="small"
          :severity="detailTab === 'scope' ? 'primary' : 'secondary'"
          @click="detailTab = 'scope'"
        />
        <Button
          :label="`Testing Requirements (${profile.requirements.length})`"
          icon="fas fa-tasks"
          size="small"
          :severity="detailTab === 'requirements' ? 'primary' : 'secondary'"
          @click="detailTab = 'requirements'"
        />
        <Button
          label="Rules of Engagement &amp; Config"
          icon="fas fa-book"
          size="small"
          :severity="detailTab === 'roe' ? 'primary' : 'secondary'"
          @click="detailTab = 'roe'"
        />
      </div>

      <div
        v-if="detailTab === 'scope'"
        class="flex-1 flex flex-col gap-3 overflow-y-auto"
      >
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div
            class="p-3 rounded bg-surface-800 border border-surface-700 flex flex-col gap-2"
          >
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold text-surface-100">
                <i class="fas fa-check-circle mr-1" />In-Scope Allowlist ({{
                  profile.allowlist.length
                }})
              </span>
              <Button
                label="Copy All"
                icon="fas fa-copy"
                size="small"
                text
                @click="
                  copyToClipboard(profile.allowlist.join('\n'), 'Allowlist')
                "
              />
            </div>
            <div class="flex gap-2">
              <InputText
                v-model="newAllowGlob"
                placeholder="Add host or wildcard (e.g. *.example.com)"
                class="w-full text-xs font-mono"
                @keyup.enter="handleAddAllowGlob"
              />
              <Button
                icon="fas fa-plus"
                size="small"
                @click="handleAddAllowGlob"
              />
            </div>
            <div class="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              <span
                v-for="glob in profile.allowlist"
                :key="glob"
                class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-surface-700 text-xs font-mono text-surface-100"
              >
                {{ glob }}
                <i
                  class="fas fa-times cursor-pointer text-surface-400 hover:text-surface-100"
                  @click="handleRemoveAllowGlob(glob)"
                />
              </span>
              <span
                v-if="profile.allowlist.length === 0"
                class="text-xs text-surface-400"
              >
                No in-scope globs added yet.
              </span>
            </div>
          </div>

          <div
            class="p-3 rounded bg-surface-800 border border-surface-700 flex flex-col gap-2"
          >
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold text-surface-100">
                <i class="fas fa-ban mr-1" />Out-of-Scope Denylist ({{
                  profile.denylist.length
                }})
              </span>
              <Button
                label="Copy All"
                icon="fas fa-copy"
                size="small"
                text
                @click="
                  copyToClipboard(profile.denylist.join('\n'), 'Denylist')
                "
              />
            </div>
            <div class="flex gap-2">
              <InputText
                v-model="newDenyGlob"
                placeholder="Add excluded host (e.g. status.example.com)"
                class="w-full text-xs font-mono"
                @keyup.enter="handleAddDenyGlob"
              />
              <Button
                icon="fas fa-plus"
                size="small"
                severity="secondary"
                @click="handleAddDenyGlob"
              />
            </div>
            <div class="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              <span
                v-for="glob in profile.denylist"
                :key="glob"
                class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-surface-700 text-xs font-mono text-surface-300"
              >
                {{ glob }}
                <i
                  class="fas fa-times cursor-pointer text-surface-400 hover:text-surface-100"
                  @click="handleRemoveDenyGlob(glob)"
                />
              </span>
              <span
                v-if="profile.denylist.length === 0"
                class="text-xs text-surface-400"
              >
                No out-of-scope exclusions specified.
              </span>
            </div>
          </div>
        </div>

        <div class="flex-1 border border-surface-700 rounded overflow-hidden">
          <DataTable
            :value="profile.assets"
            striped-rows
            size="small"
            scrollable
            scroll-height="flex"
          >
            <template #empty>
              <div class="p-4 text-center text-xs text-surface-400">
                No individual assets listed. Use the Allowlist / Denylist boxes
                above to manage globs.
              </div>
            </template>
            <Column
              field="endpoint"
              header="Endpoint"
              class="font-mono text-xs"
            />
            <Column
              field="normalizedGlob"
              header="Caido Glob"
              class="font-mono text-xs"
            >
              <template #body="{ data }">
                <span>{{ data.normalizedGlob ?? "Non-HTTP / Manual" }}</span>
              </template>
            </Column>
            <Column field="type" header="Type" class="text-xs" />
            <Column field="tier" header="Tier / Scope" class="text-xs">
              <template #body="{ data }">
                <span class="px-2 py-0.5 rounded bg-surface-700 text-xs">
                  {{ data.inScope ? "IN" : "OUT" }} - {{ data.tier }}
                </span>
              </template>
            </Column>
            <Column field="description" header="Notes" class="text-xs" />
          </DataTable>
        </div>
      </div>

      <div
        v-else-if="detailTab === 'requirements'"
        class="flex-1 flex flex-col gap-3 overflow-y-auto"
      >
        <div
          class="grid grid-cols-1 md:grid-cols-12 gap-2 p-2.5 rounded bg-surface-800 border border-surface-700 items-end"
        >
          <div class="md:col-span-2 flex flex-col gap-1">
            <label class="text-xs text-surface-300">Category</label>
            <InputText v-model="newReqCategory" class="w-full text-xs" />
          </div>
          <div class="md:col-span-3 flex flex-col gap-1">
            <label class="text-xs text-surface-300">Requirement Title</label>
            <InputText
              v-model="newReqTitle"
              placeholder="e.g. Test GraphQL Introspection"
              class="w-full text-xs"
            />
          </div>
          <div class="md:col-span-3 flex flex-col gap-1">
            <label class="text-xs text-surface-300">Description</label>
            <InputText
              v-model="newReqDescription"
              placeholder="Notes or instructions"
              class="w-full text-xs"
            />
          </div>
          <div class="md:col-span-3 flex flex-col gap-1">
            <label class="text-xs text-surface-300"
              >HTTPQL Filter (optional)</label
            >
            <InputText
              v-model="newReqHttpql"
              placeholder='req.path.cont:"/graphql"'
              class="w-full text-xs font-mono"
            />
          </div>
          <div class="md:col-span-1">
            <Button
              icon="fas fa-plus"
              label="Add"
              size="small"
              class="w-full"
              @click="handleAddCustomRequirement"
            />
          </div>
        </div>

        <div class="flex-1 border border-surface-700 rounded overflow-hidden">
          <DataTable
            :value="profile.requirements"
            striped-rows
            size="small"
            scrollable
            scroll-height="flex"
          >
            <Column field="category" header="Category" class="text-xs w-36" />
            <Column field="title" header="Requirement &amp; Guidance">
              <template #body="{ data }">
                <div class="flex flex-col gap-0.5">
                  <span class="text-xs font-semibold text-surface-100">
                    {{ data.title }}
                  </span>
                  <span class="text-xs text-surface-400">
                    {{ data.description }}
                  </span>
                  <span
                    v-if="data.httpqlFilter !== undefined"
                    class="text-xs font-mono text-surface-300"
                  >
                    HTTPQL: {{ data.httpqlFilter }}
                  </span>
                </div>
              </template>
            </Column>
            <Column field="status" header="Status" class="w-28 text-xs">
              <template #body="{ data }">
                <Button
                  :label="data.status.toUpperCase()"
                  size="small"
                  :severity="
                    data.status === 'verified' || data.status === 'enforced'
                      ? 'primary'
                      : 'secondary'
                  "
                  class="w-full text-xs"
                  @click="cycleRequirementStatus(data)"
                />
              </template>
            </Column>
            <Column header="Actions" class="w-32 text-right">
              <template #body="{ data }">
                <div class="flex justify-end gap-1">
                  <Button
                    v-if="data.httpqlFilter !== undefined"
                    icon="fas fa-filter"
                    size="small"
                    severity="secondary"
                    text
                    title="Create Caido HTTPQL Filter Preset"
                    @click="
                      handleCreateFilterPreset(
                        `[${profile.handle}] ${data.title}`,
                        data.id,
                        data.httpqlFilter,
                      )
                    "
                  />
                  <Button
                    icon="fas fa-trash"
                    size="small"
                    severity="secondary"
                    text
                    @click="handleDeleteRequirement(data.id)"
                  />
                </div>
              </template>
            </Column>
          </DataTable>
        </div>
      </div>

      <div
        v-else-if="detailTab === 'roe'"
        class="flex-1 flex flex-col gap-3 overflow-y-auto"
      >
        <div
          class="p-3 rounded bg-surface-800 border border-surface-700 flex flex-col gap-3"
        >
          <div class="text-xs font-semibold text-surface-100">
            Edit Program Testing Parameters (Headers, User-Agent, RPS)
          </div>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div class="flex flex-col gap-1">
              <label class="text-xs text-surface-300"
                >Required Request Header</label
              >
              <InputText
                v-model="editHeader"
                placeholder="X-Intigriti-Username: {username}"
                class="w-full text-xs font-mono"
              />
            </div>
            <div class="flex flex-col gap-1">
              <label class="text-xs text-surface-300"
                >Required User-Agent</label
              >
              <InputText
                v-model="editUserAgent"
                placeholder="Intigriti-{username}"
                class="w-full text-xs font-mono"
              />
            </div>
            <div class="flex flex-col gap-1">
              <label class="text-xs text-surface-300">Max Automated RPS</label>
              <InputNumber
                v-model="editRps"
                :min="0"
                :max="10000"
                placeholder="No limit"
                class="w-full text-xs"
              />
            </div>
          </div>
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-4">
              <div class="flex items-center gap-2">
                <Checkbox
                  v-model="editIntigritiMe"
                  :binary="true"
                  input-id="edit-intigriti-me"
                />
                <label for="edit-intigriti-me" class="text-xs text-surface-200">
                  Require @intigriti.me email
                </label>
              </div>
              <div class="flex items-center gap-2">
                <Checkbox
                  v-model="editSafeHarbour"
                  :binary="true"
                  input-id="edit-safe-harbour"
                />
                <label for="edit-safe-harbour" class="text-xs text-surface-200">
                  Safe Harbour
                </label>
              </div>
            </div>
            <Button
              label="Save Requirement Parameters"
              icon="fas fa-save"
              size="small"
              @click="handleSaveRequirementsEdits"
            />
          </div>
        </div>

        <div class="flex-1 flex flex-col gap-1">
          <span class="text-xs font-semibold text-surface-200">
            Rules of Engagement / Raw Program Policy
          </span>
          <Textarea
            :model-value="profile.testingRequirements.roeDescription"
            readonly
            rows="10"
            class="w-full flex-1 font-mono text-xs"
          />
        </div>
      </div>
    </template>
  </Card>
</template>
