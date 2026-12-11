import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { load as parseYaml } from 'js-yaml';

export type RuleCoverageStatus = 'automated' | 'partial' | 'manual' | 'unsupported';

export interface RuleDefinition {
  id: string;
  version: number;
  category: string;
  coverage_status: RuleCoverageStatus;
  title: string;
  description: string;
  applies_to: string[];
  inputs: Record<string, unknown>;
  tolerance: Record<string, unknown> | null;
  clause_reference: string | null;
  default_severity: 'critical' | 'major' | 'minor' | 'advisory';
  approval_status: 'draft' | 'approved' | 'deprecated';
  pack_version: string;
  content_hash: string;
}

export interface LoadedRulePack {
  pack_id: string;
  pack_version: string;
  title: string;
  description: string;
  pack_hash: string;
  rules: RuleDefinition[];
}

interface ManifestYaml {
  pack_id: string;
  pack_version: string;
  title: string;
  description: string;
  files: string[];
}

interface RuleFileYaml {
  rules: Array<{
    id: string;
    version: number;
    category?: string;
    coverage_status?: RuleCoverageStatus;
    title: string;
    description: string;
    applies_to: string[];
    inputs: Record<string, unknown>;
    tolerance?: Record<string, unknown> | null;
    clause_reference?: string | null;
    default_severity: 'critical' | 'major' | 'minor' | 'advisory';
    approval_status: 'draft' | 'approved' | 'deprecated';
  }>;
}

export function loadRulePack(packName = 'nh753b'): LoadedRulePack {
  const packDir = path.resolve(process.cwd(), 'backend', 'rules', 'packs', packName);
  const manifestPath = path.join(packDir, 'manifest.yaml');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Rule pack manifest not found: ${packName}`);
  }

  const manifestRaw = fs.readFileSync(manifestPath, 'utf8');
  const manifest = parseYaml(manifestRaw) as ManifestYaml;
  const packHashBuilder = crypto.createHash('sha256').update(manifestRaw);

  const rules: RuleDefinition[] = [];
  for (const relFile of manifest.files) {
    const fullPath = path.join(packDir, relFile);
    const fileRaw = fs.readFileSync(fullPath, 'utf8');
    packHashBuilder.update(fileRaw);
    const parsed = parseYaml(fileRaw) as RuleFileYaml;
    for (const r of parsed.rules || []) {
      const category = r.category || (r.id.match(/^R-([A-Z])/)?.[1] ?? 'A');
      const coverageStatus: RuleCoverageStatus = r.coverage_status || 'automated';
      const ruleCanonical = JSON.stringify({
        id: r.id,
        version: r.version,
        category,
        coverage_status: coverageStatus,
        applies_to: r.applies_to,
        inputs: r.inputs,
        tolerance: r.tolerance ?? null,
        clause_reference: r.clause_reference ?? null,
        default_severity: r.default_severity,
      });
      const contentHash = crypto.createHash('sha256').update(ruleCanonical).digest('hex').slice(0, 16);
      rules.push({
        id: r.id,
        version: r.version,
        category,
        coverage_status: coverageStatus,
        title: r.title,
        description: r.description,
        applies_to: r.applies_to,
        inputs: r.inputs,
        tolerance: r.tolerance ?? null,
        clause_reference: r.clause_reference ?? null,
        default_severity: r.default_severity,
        approval_status: r.approval_status,
        pack_version: manifest.pack_version,
        content_hash: contentHash,
      });
    }
  }

  return {
    pack_id: manifest.pack_id,
    pack_version: manifest.pack_version,
    title: manifest.title,
    description: manifest.description,
    pack_hash: packHashBuilder.digest('hex'),
    rules,
  };
}
