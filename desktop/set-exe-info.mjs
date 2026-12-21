// Puts D’Orchestra's icon and name on DOrchestra.exe (pure JavaScript, no wine). Run after electron-builder --dir.
import fs from 'fs';
import * as PE from 'pe-library';
import * as ResEdit from 'resedit';
const [exePath, icoPath, version] = process.argv.slice(2);
const exe = PE.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const res = PE.NtExecutableResource.from(exe);
const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const g = groups[0] || { id: 1, lang: 1033 };
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, ico.icons.map(i => i.data));
const vis = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
const vi = vis[0];
const [a, b, c] = version.split('.').map(Number);
const lang = vi.getAllLanguagesForStringValues()[0] || { lang: 1033, codepage: 1200 };
vi.setStringValues(lang, { ProductName: 'D’Orchestra', FileDescription: 'D’Orchestra', CompanyName: 'Dominion AI Consult & Works', LegalCopyright: 'Dominion AI Consult & Works',
  InternalName: 'DOrchestra', OriginalFilename: 'DOrchestra.exe', FileVersion: version, ProductVersion: version });
vi.removeStringValue(lang, 'SquirrelAwareVersion');
vi.setFileVersion(a, b, c, 0, lang.lang); vi.setProductVersion(a, b, c, 0, lang.lang);
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('exe icon and name set');
