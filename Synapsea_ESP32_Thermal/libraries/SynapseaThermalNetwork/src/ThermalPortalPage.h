#pragma once

static const char SYNAPSEA_PORTAL_PAGE[] PROGMEM = R"HTML(<!doctype html>
<html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Wi-Fi | Synapsea</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:38rem;padding:1.25rem;background:#050816;color:#fff;font:1rem/1.5 system-ui}
header{display:flex;justify-content:space-between;align-items:center;gap:.75rem}a,.brand{color:#00d4ff}.brand{font-weight:800;letter-spacing:.08em}
section,form{background:#0c1628;border:1px solid #26344a;border-radius:18px;padding:1rem;margin-top:1rem}
h1{margin:.6rem 0}p{margin:.35rem 0;color:#b6c5da}label{display:block;margin-top:.85rem}
button,input,select{font:inherit;color:inherit;background:#050816;border:1px solid #536783;border-radius:9px;padding:.65rem;min-width:0}
input,select{width:100%}button{cursor:pointer}.row{display:flex;gap:.5rem;margin:.5rem 0}.primary{background:#00d4ff;color:#050816;border-color:#00d4ff;font-weight:700;margin-top:1rem;width:100%}
</style>
<header><span class="brand">SYNAPSEA</span><a href="/">Imagem térmica</a></header>
<h1>Configurar Wi-Fi</h1>
<section aria-label="Conexão"><p id="link">Consultando a placa…</p><p id="internet"></p><p id="upload"></p></section>
<form action="/wifi" method="post">
<p id="message" role="status">Selecione uma rede de 2,4 GHz ou digite o nome.</p>
<label for="networks">Redes próximas</label>
<div class="row"><select id="networks"><option value="">Digitar rede manualmente</option></select><button type="button" id="scan">Buscar</button></div>
<p id="scanStatus" role="status"></p>
<label for="ssid">Nome da rede (SSID)</label><input id="ssid" name="ssid" required maxlength="32">
<label for="password">Senha da rede</label>
<div class="row"><input id="password" name="password" type="password" maxlength="63" autocomplete="off">
<button type="button" id="reveal" aria-controls="password" aria-pressed="false">Mostrar</button></div>
<button class="primary" type="submit">Conectar</button>
</form>
<script>
const byId = id => document.getElementById(id);
const signal = db => db >= -60 ? 'forte' : db >= -75 ? 'médio' : 'fraco';
const networks = byId('networks');
networks.onchange = () => { if (networks.value) byId('ssid').value = networks.value; };
byId('reveal').onclick = () => {
  const password = byId('password'), show = password.type === 'password';
  password.type = show ? 'text' : 'password';
  byId('reveal').textContent = show ? 'Ocultar' : 'Mostrar';
  byId('reveal').setAttribute('aria-pressed', String(show));
};
async function scan() {
  byId('scan').disabled = true;
  byId('scanStatus').textContent = 'Buscando redes de 2,4 GHz…';
  try {
    for (let i = 0; i < 12; i++) {
      const response = await fetch('/wifi/scan', {cache:'no-store'});
      if (response.status === 202) { await new Promise(resolve => setTimeout(resolve, 750)); continue; }
      if (!response.ok) throw Error(await response.text());
      const rows = await response.json();
      networks.length = 1;
      for (const {ssid, rssi} of rows.sort((a,b) => b.rssi-a.rssi)) {
        if (ssid && !Array.from(networks.options).some(option => option.value === ssid))
          networks.add(new Option(ssid + ' · ' + signal(rssi) + ' (' + rssi + ' dBm)', ssid));
      }
      byId('scanStatus').textContent = networks.length > 1 ? '' : 'Nenhuma rede encontrada. Você pode digitar o SSID.';
      return;
    }
    throw Error('A busca demorou. Tente novamente.');
  } catch (error) { byId('scanStatus').textContent = error.message; }
  finally { byId('scan').disabled = false; }
}
async function status() {
  try {
    const response = await fetch('/wifi/status', {cache:'no-store'});
    if (!response.ok) throw Error();
    const data = await response.json();
    byId('link').textContent = data.connected ? 'Wi-Fi conectado · sinal ' + signal(data.rssi) + ' (' + data.rssi + ' dBm)' : 'Wi-Fi externo desconectado';
    byId('internet').textContent = data.uploaded ? 'Internet verificada pelo servidor' : 'Internet ainda não confirmada';
    byId('upload').textContent = data.uploaded ? 'Servidor aceitou quadro recente' : 'Sem confirmação recente do servidor';
    byId('message').textContent = data.message;
  } catch {
    byId('link').textContent = 'Placa indisponível. Reconecte o celular à Synapsea-Termico.';
    byId('internet').textContent = byId('upload').textContent = '';
  } finally { setTimeout(status, 3000); }
}
byId('scan').onclick = scan;
status(); scan();
</script></html>)HTML";
