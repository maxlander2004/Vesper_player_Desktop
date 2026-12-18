import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import AdmZip from 'adm-zip';
import { storage } from './storage';
import { writeFileSafe } from './fileUtils';
import type { ModuleInfo, RepositoryInfo } from '../../shared/types';

function toRawBase(repoUrl: string): string {
  let u = repoUrl.trim().replace(/\.git$/i, '');
  // github.com/user/repo -> raw.githubusercontent.com/user/repo/main
  const m = u.match(/github\.com\/([^/]+)\/([^/]+)/);
  if (m) {
    return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/main`;
  }
  // already raw or custom: assume trailing path
  if (u.endsWith('/')) u = u.slice(0, -1);
  return u;
}

function resolveUrl(base: string, p: string): string {
  if (/^https?:\/\//i.test(p)) return p;
  if (p.startsWith('/')) return base + p;
  return base + '/' + p;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function fetchJson(url: string): Promise<any> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function fetchBuffer(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const ab = await res.arrayBuffer();
  return Buffer.from(ab);
}

function sha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

const modulesDir = () => path.join(app.getPath('userData'), 'modules');

class ModuleManager {
  private sandboxes: Map<string, { context: any; moduleJson: any }> = new Map();

  async fetchRepository(repoUrl: string) {
    const base = toRawBase(repoUrl);
    const repository = await fetchJson(resolveUrl(base, 'repository.json'));
    const catalogue = await fetchJson(resolveUrl(base, 'catalogue.json')).catch(() => null);
    const shaText = await fetchText(resolveUrl(base, 'SHA256SUMS')).catch(() => '');
    const installed = storage.getInstalledModules();
    const moduleStates = storage.getModuleStates();

    const repoInfo: RepositoryInfo = {
      url: repoUrl,
      repositoryId: repository.repositoryId,
      name: repository.name,
      enabled: repository.enabled !== false,
      bundleVersion: catalogue?.bundleVersion ?? repository?.bundle?.version,
      minAppVersion: repository?.bundle?.minAppVersion ?? catalogue?.minAppVersion,
    };

    const mods = (repository.modules || []).map((m: any) => {
      const inst = installed[m.moduleId];
      let status: ModuleInfo['status'] = 'not-installed';
      if (inst) {
        if (inst.version === m.version) status = moduleStates[m.moduleId] === false ? 'disabled' : 'active';
        else status = 'update-available';
      }
      const info: ModuleInfo = {
        moduleId: m.moduleId,
        name: m.name,
        version: m.version,
        contentType: m.contentType,
        enabled: moduleStates[m.moduleId] !== false,
        status,
        installedVersion: inst?.version,
        packageUrl: m.packageUrl,
        sha256: m.sha256,
        changelog: m.changelog,
        presentation: m.presentation || (catalogue?.modules?.find((c: any) => (c.file || '').split('/').pop() === (m.packageUrl || m.packagePath || '').split('/').pop())?.presentation),
        config: null,
      };
      return info;
    });

    storage.setRepoMeta({ ...storage.getRepoMeta(), [repoUrl]: { repository, catalogue, shaText, fetchedAt: Date.now() } });
    return { repoInfo, modules: mods, catalogue, shaText };
  }

  async installModule(repoUrl: string, moduleId: string, version?: string) {
    const base = toRawBase(repoUrl);
    const repository = await fetchJson(resolveUrl(base, 'repository.json'));
    const m = (repository.modules || []).find((x: any) => x.moduleId === moduleId);
    if (!m) throw new Error('Module not found in repository');
    const url = m.packageUrl || resolveUrl(base, m.packagePath || '');
    const buf = await fetchBuffer(url);
    const hash = sha256(buf);
    if (storage.getSettings().checksumVerification && m.sha256 && hash !== m.sha256) {
      throw new Error(`Checksum mismatch: ${hash} !== ${m.sha256}`);
    }
    // verify against SHA256SUMS if present
    const shaText = await fetchText(resolveUrl(base, 'SHA256SUMS')).catch(() => '');
    // find entry matching module file name
    // best-effort: if a line contains the zip filename, verify
    const fname = url.split('/').pop() || '';
    const line = shaText.split('\n').find((l) => l.includes(fname));
    if (line && storage.getSettings().checksumVerification) {
      const expected = line.trim().split(/\s+/)[0];
      if (expected && expected !== hash) throw new Error('SHA256SUMS checksum mismatch');
    }

    const dir = path.join(modulesDir(), moduleId, m.version);
    fs.mkdirSync(dir, { recursive: true });
    const zipPath = path.join(dir, fname || 'module.zip');
    await writeFileSafe(zipPath, buf);
    const zip = new AdmZip(zipPath);
    zip.extractAllTo(dir, true);

    // read module.json
    let moduleJson: any = null;
    const mj = path.join(dir, 'module.json');
    if (fs.existsSync(mj)) moduleJson = JSON.parse(fs.readFileSync(mj, 'utf8'));

    const installed = storage.getInstalledModules();
    installed[moduleId] = {
      name: m.name,
      version: m.version,
      path: dir,
      installedAt: Date.now(),
      sha256: hash,
      moduleJson,
    };
    storage.setInstalledModules(installed);

    // load sandbox
    await this.loadModule(moduleId);
    return { moduleId, version: m.version, path: dir };
  }

  async loadModule(moduleId: string) {
    const installed = storage.getInstalledModules();
    const inst = installed[moduleId];
    if (!inst) return false;
    const entryPath = path.join(inst.path, inst.moduleJson?.config?.runtime?.entry || 'index.js');
    if (!fs.existsSync(entryPath)) return false;
    const code = fs.readFileSync(entryPath, 'utf8');
    const ctx: any = {
      console,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      fetch: (url: any, opts?: any) => fetch(url, opts),
      fetchv2: async (url: any, headers?: any, method?: string, body?: any, opts?: any) => {
        try {
          const res = await fetch(url, {
            method: method || 'GET',
            headers: headers || {},
            body: body || undefined,
            redirect: opts?.followRedirects === false ? 'manual' : 'follow',
          });
          const text = await res.text();
          let json: any = null;
          try { json = JSON.parse(text); } catch {}
          return {
            ok: res.ok,
            status: res.status,
            text,
            body: text,
            json,
            headers: Object.fromEntries(res.headers.entries()),
          };
        } catch (e: any) {
          return { ok: false, status: 0, text: '', body: '', json: null, error: String(e?.message || e) };
        }
      },
      URL,
      URLSearchParams,
      Buffer,
      atob: (s: string) => Buffer.from(s, 'base64').toString('binary'),
      btoa: (s: string) => Buffer.from(s, 'binary').toString('base64'),
      globalThis: null as any,
    };
    ctx.globalThis = ctx;
    const script = new vm.Script(code, { filename: entryPath });
    const context = vm.createContext(ctx);
    script.runInContext(context, { timeout: 30000 });
    this.sandboxes.set(moduleId, { context, moduleJson: inst.moduleJson });
    return true;
  }

  async loadAllInstalled() {
    const installed = storage.getInstalledModules();
    for (const id of Object.keys(installed)) {
      try { await this.loadModule(id); } catch (e) { console.error('load fail', id, e); }
    }
  }

  getSandbox(moduleId: string) {
    return this.sandboxes.get(moduleId);
  }

  async call(moduleId: string, fn: string, ...args: any[]) {
    let sb = this.sandboxes.get(moduleId);
    if (!sb) {
      // Load the module again when its sandbox is missing (for example after an update).
      await this.loadModule(moduleId);
      sb = this.sandboxes.get(moduleId);
    }
    if (!sb) throw new Error('Module not loaded: ' + moduleId);
    const f = sb.context[fn];
    if (typeof f !== 'function') throw new Error('Function not found: ' + fn);
    let timer: NodeJS.Timeout | null = null;
    try {
      // Never let a slow or stuck source freeze the page (search, details, downloads).
      const result = await Promise.race([
        Promise.resolve().then(() => f(...args)),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('The source took too long to answer.')), 45000);
        }),
      ]);
      return result;
    } catch (e: any) {
      const msg = typeof e === 'string' ? e : (e?.message || String(e));
      throw new Error(msg.replace(/^Error:\s*/i, ''));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  listInstalled() {
    return storage.getInstalledModules();
  }

  async removeModule(moduleId: string) {
    const installed = storage.getInstalledModules();
    const inst = installed[moduleId];
    if (inst?.path) {
      try { fs.rmSync(inst.path, { recursive: true, force: true }); } catch {}
    }
    delete installed[moduleId];
    storage.setInstalledModules(installed);
    this.sandboxes.delete(moduleId);
  }


  toggleModule(moduleId: string, enabled: boolean) {
    const states = storage.getModuleStates();
    states[moduleId] = enabled;
    storage.setModuleStates(states);
  }

  isEnabled(moduleId: string): boolean {
    const states = storage.getModuleStates();
    return states[moduleId] !== false;
  }
}

export const moduleManager = new ModuleManager();
