const fs = require('node:fs');
const vm = require('node:vm');
const dir = 'dist/renderer/';
for (const filename of fs.readdirSync(dir)) {
  const text = fs.readFileSync(dir + filename, 'utf8');
  if (filename.endsWith('.js')) new vm.Script(text, {filename});
  if (filename.endsWith('.html')) {
    for (const [, body] of text.matchAll(/<script>([^]*?)<\/script>/g)) new vm.Script(body, {filename});
  }
}
