import { spawnSync } from 'node:child_process';
import { realpathSync, lstatSync, appendFileSync } from 'node:fs';
import { resolve, relative, isAbsolute, sep, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const levels = ['info','low','moderate','high','critical'];
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const safePackage = /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i;
const MAX_OUTPUT = 8 * 1024 * 1024;
const fail = reason => ({ok:false,reason,counts:null,findings:[]});

// Never echo untrusted registry error text or advisory URLs into CI logs.
export function assessAudit(result) {
  if (!result || result.error || result.signal || !Number.isInteger(result.status)) return fail('execution_failed');
  if (typeof result.stdout !== 'string' || Buffer.byteLength(result.stdout) > MAX_OUTPUT) return fail('invalid_output');
  let report;
  try { report = JSON.parse(result.stdout); } catch { return fail('invalid_json'); }
  if (!record(report)) return fail('invalid_schema');
  if (Object.hasOwn(report,'error')) return fail('registry_or_audit_error');
  if (report.auditReportVersion !== 2 || !record(report.vulnerabilities) || !record(report.metadata?.vulnerabilities)) return fail('invalid_schema');
  const counts = Object.fromEntries(levels.map(level=>[level,0]));
  const findings = [];
  for (const [name, entry] of Object.entries(report.vulnerabilities)) {
    if (!safePackage.test(name) || name.length > 214 || !record(entry) || entry.name !== name || !levels.includes(entry.severity)) return fail('invalid_finding');
    counts[entry.severity]++;
    if (['high','critical'].includes(entry.severity)) findings.push({name,severity:entry.severity});
  }
  const meta = report.metadata.vulnerabilities;
  const total = Object.values(counts).reduce((a,b)=>a+b,0);
  if (levels.some(level=>!Number.isSafeInteger(meta[level]) || meta[level] !== counts[level]) || meta.total !== total) return fail('inconsistent_counts');
  if (counts.high || counts.critical) return {ok:false,reason:'high_or_critical_findings',counts,findings};
  if (result.status !== 0) return {ok:false,reason:'nonzero_exit_without_high_findings',counts,findings};
  return {ok:true,reason:'no_high_or_critical_findings',counts,findings};
}

export function resolveLockfile(root, path) {
  if (typeof path !== 'string' || !path || isAbsolute(path) || path.includes('\\') || path.split('/').some(p=>!p || p==='.' || p==='..' || p==='.git' || p==='node_modules') || path.split('/').at(-1)!=='package-lock.json') throw new Error('invalid_lockfile_path');
  const base=realpathSync(root), file=resolve(base,path), actual=realpathSync(file), rel=relative(base,actual);
  if (actual!==file || isAbsolute(rel) || rel==='..' || rel.startsWith('..'+sep) || !lstatSync(file).isFile()) throw new Error('unsafe_lockfile');
  return file;
}

export function runAudit(root, {run=spawnSync, env=process.env}={}) {
  const listed=run('git',['ls-files','-z'],{cwd:root,encoding:'utf8',timeout:10000,maxBuffer:MAX_OUTPUT});
  if (listed.error || listed.signal || listed.status!==0 || typeof listed.stdout!=='string') return {ok:false,reason:'git_inventory_failed',reports:[]};
  const paths=listed.stdout.split('\0').filter(p=>p.split('/').at(-1)==='package-lock.json' && !p.split('/').includes('node_modules'));
  if (!paths.length || !paths.includes('package-lock.json') || new Set(paths).size!==paths.length) return {ok:false,reason:'missing_or_invalid_lockfile_inventory',reports:[]};
  const reports=[];
  for (const path of paths.sort()) {
    let file;
    try { file=resolveLockfile(root,path); } catch { reports.push({path:path.replace(/[^a-zA-Z0-9_./-]/g,'?'),...fail('unsafe_or_missing_lockfile')});continue; }
    const result=run('npm',['audit','--json','--audit-level=high','--omit=dev','--ignore-scripts','--package-lock-only','--registry=https://registry.npmjs.org/'],{cwd:dirname(file),encoding:'utf8',timeout:120000,maxBuffer:MAX_OUTPUT,env:{...env,NPM_CONFIG_IGNORE_SCRIPTS:'true',NPM_CONFIG_FUND:'false',NPM_CONFIG_UPDATE_NOTIFIER:'false'}});
    reports.push({path:path.replace(/[^a-zA-Z0-9_./-]/g,'?'),...assessAudit(result)});
  }
  return {ok:reports.every(r=>r.ok),reason:reports.every(r=>r.ok)?'audit_passed':'audit_blocked',reports};
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result=runAudit(process.cwd());
    const output=JSON.stringify(result,null,2);
    console.log(output);
    if(process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## Production dependency audit\n\n```json\n'+output+'\n```\n');
    if(!result.ok) process.exitCode=1;
  } catch { console.error('Production dependency audit failed to produce evidence');process.exitCode=1; }
}
