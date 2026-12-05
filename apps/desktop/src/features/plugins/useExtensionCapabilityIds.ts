import { useCallback, useEffect, useState } from "react";
import type { McpServerRecord, UserSkillRecord } from "@trail/shared";
import { api } from "../../lib/api";

/**
 * Installed capability ids shown beside the extension page's top-level tabs.
 *
 * The marketplace panels already track their own installed state internally;
 * this read backs only the header count badge and the panels' `installedIds`
 * prop. It is scoped to the global directory, matching the connector panel's
 * default level, and a failed read leaves the previous ids in place rather
 * than blanking the header.
 */
export function useExtensionCapabilityIds() {
  const [skillIds, setSkillIds] = useState<string[]>([]);
  const [connectorIds, setConnectorIds] = useState<string[]>([]);

  const reload = useCallback(async () => {
    const [skills, servers] = await Promise.all([
      api
        .listUserSkills({ level: "global" })
        .then((res) => (res.skills ?? []) as UserSkillRecord[])
        .catch(() => [] as UserSkillRecord[]),
      api
        .listMcpServers({ level: "global" })
        .then((res) => (res.servers ?? []) as McpServerRecord[])
        .catch(() => [] as McpServerRecord[]),
    ]);
    setSkillIds(skills.map((skill) => skill.id));
    setConnectorIds(servers.map((server) => server.id));
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { skillIds, connectorIds, reloadCapabilityIds: reload };
}
