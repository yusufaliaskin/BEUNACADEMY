const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const BACKUP_RULES = `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
  <exclude domain="sharedpref" path="SecureStore" />
  <exclude domain="sharedpref" path="beun_widgets" />
  <exclude domain="database" path="." />
  <exclude domain="file" path="SQLite/" />
</full-backup-content>
`;

const EXTRACTION_RULES = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
    <exclude domain="sharedpref" path="SecureStore" />
    <exclude domain="sharedpref" path="beun_widgets" />
    <exclude domain="database" path="." />
    <exclude domain="file" path="SQLite/" />
  </cloud-backup>
  <device-transfer>
    <exclude domain="sharedpref" path="SecureStore" />
    <exclude domain="sharedpref" path="beun_widgets" />
    <exclude domain="database" path="." />
    <exclude domain="file" path="SQLite/" />
  </device-transfer>
</data-extraction-rules>
`;

/**
 * Keeps the AndroidManifest backup resource references backed by real files in
 * every prebuild, so SecureStore tokens are never included in cloud backup or
 * device-to-device transfer.
 */
module.exports = function withSecureStoreBackup(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const xmlDir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(path.join(xmlDir, 'secure_store_backup_rules.xml'), BACKUP_RULES);
      fs.writeFileSync(path.join(xmlDir, 'secure_store_data_extraction_rules.xml'), EXTRACTION_RULES);
      return cfg;
    },
  ]);
};
