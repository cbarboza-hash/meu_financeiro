'use strict';
const $ = s => document.querySelector(s);
const brl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let cfg = {};
try { cfg = JSON.parse(localStorage.getItem('despesas_cfg') || '{}'); } catch (e) {}

const hoje = new Date();
let mes = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
let dados = { despesas: [], receitas: [] };

// ---------- meses ----------
const idx = s => { const [y, m] = s.split('-').map(Number); return y * 12 + m - 1; };
const doIdx = i => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const nomeMes = s => { const [y, m] = s.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); };

const normMes = s => {
  s = String(s ?? '').trim();
  const p2 = n => String(n).padStart(2, '0');
  let m = s.match(/^(\d{4})-(\d{1,2})/);            // 2027-01 ou 2027-01-01T...
  if (m) return `${m[1]}-${p2(m[2])}`;
  m = s.match(/^(\d{1,2})\/(\d{4})$/);              // 01/2027
  if (m) return `${m[2]}-${p2(m[1])}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);    // 01/01/2027
  if (m) return `${m[3]}-${p2(m[2])}`;
  const d = new Date(s);                            // "Fri Jan 01 2027 00:00:00 GMT-0300 ..."
  return isNaN(d) ? '' : `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
};

// ---------- API ----------
async function api(corpo) {
  if (!cfg.url) throw new Error('Configure a conexão com a planilha (botão "Conexão").');
  let j;
  try {
    const r = await fetch(cfg.url, { method: 'POST', body: JSON.stringify({ ...corpo, token: cfg.token }) });
    j = await r.json();
  } catch (e) {
    throw new Error('Não consegui falar com o Apps Script. Confira se a implantação está com acesso "Qualquer pessoa", se a URL termina em /exec e se foi publicada uma nova versão após cada alteração no código.');
  }
  if (!j.ok) throw new Error(j.erro || 'Erro desconhecido');
  return j;
}
function aviso(msg) { const a = $('#aviso'); a.textContent = msg || ''; a.hidden = !msg; }

async function carregar() {
  try {
    aviso('');
    const j = await api({ action: 'list' });
    dados = {
      despesas: j.despesas.map(d => ({ ...d, bruto: d.primeira, primeira: normMes(d.primeira), dia: Number(d.dia), valor: Number(d.valor), parcelas: Number(d.parcelas) })),
      receitas: j.receitas.map(r => ({ ...r, mes: normMes(r.mes), dia: Number(r.dia), valor: Number(r.valor) }))
    };
  } catch (e) { aviso(e.message); }
  render();
}
async function enviar(corpo) {
  try { aviso(''); await api(corpo); await carregar(); }
  catch (e) { aviso(e.message); }
}

// ---------- regras ----------
function ativaNoMes(d) {
  const delta = idx(mes) - idx(d.primeira);
  if (delta < 0) return false;
  return d.parcelas === 0 || delta < d.parcelas;
}
const parcelaAtual = d => idx(mes) - idx(d.primeira) + 1;
const estaPaga = d => (d.pagos || '').split(',').includes(mes);
const receitaDe = dia => (dados.receitas.find(r => r.mes === mes && r.dia === dia) || {}).valor || 0;

// ---------- render ----------
function render() {
  $('#tituloMes').textContent = nomeMes(mes);
  const semMes = dados.despesas.filter(d => !d.primeira).length;
  $('#info').textContent = `${dados.despesas.length} despesa(s) na planilha, ${dados.despesas.filter(ativaNoMes).length} neste mês` +
    (semMes ? ` — ${semMes} sem mês de início válido (lido: "${dados.despesas.find(d => !d.primeira).bruto}")` : '');
  const doMes = dados.despesas.filter(ativaNoMes);
  const dias = [5, 20]; // dois blocos fixos, como na planilha

  $('#grupos').innerHTML = dias.map(dia => {
    const lista = doMes.filter(d => d.dia === dia);
    const total = lista.reduce((s, d) => s + d.valor, 0);
    const falta = lista.filter(d => !estaPaga(d)).reduce((s, d) => s + d.valor, 0);
    const recebo = receitaDe(dia);
    const sobra = recebo - total;

    const linhas = lista.map(d => `
      <tr class="${estaPaga(d) ? 'paga' : ''}">
        <td><input type="checkbox" class="chk" data-pay="${d.id}" ${estaPaga(d) ? 'checked' : ''} aria-label="Marcar ${esc(d.descricao)} como paga"></td>
        <td class="desc"><strong>${esc(d.descricao)}</strong>${d.dono || d.obs ? `<small>${esc([d.dono, d.obs].filter(Boolean).join(' — '))}</small>` : ''}</td>
        <td class="parc hide">${d.parcelas === 0 ? 'fixa' : `${parcelaAtual(d)}/${d.parcelas}`}</td>
        <td class="num">${brl(d.valor)}</td>
        <td class="num"><button class="mini" data-edit="${d.id}">Editar</button> <button class="mini" data-del="${d.id}">Excluir</button></td>
      </tr>`).join('');

    return `
    <section class="grupo dia${dia}">
      <div class="lista">
        <div class="cab"><h2>Despesas do dia ${String(dia).padStart(2, '0')}</h2><button class="mini" data-new="${dia}">+ Incluir no dia ${String(dia).padStart(2, '0')}</button></div>
        ${lista.length ? `<table>
          <thead><tr><th></th><th>Despesa</th><th class="hide">Parcela</th><th class="num">Valor</th><th></th></tr></thead>
          <tbody>${linhas}</tbody></table>` : `<p class="vazio">Nenhuma despesa neste dia em ${nomeMes(mes)}.</p>`}
      </div>
      <aside class="resumo">
        <h3>Total dia ${String(dia).padStart(2, '0')}: ${brl(total)}</h3>
        <div class="linha-r">Falta pagar <span class="pill falta">${brl(falta)}</span></div>
        <div class="linha-r"><label for="rec${dia}">Recebo</label><input id="rec${dia}" class="rec-in" type="number" inputmode="decimal" step="0.01" min="0" placeholder="0,00" data-rec="${dia}" value="${recebo || ''}"></div>
        <div class="linha-r">Valor pós pg <span class="pill ${sobra < 0 ? 'neg' : 'ok'}">${brl(sobra)}</span></div>
      </aside>
    </section>`;
  }).join('');
}

// ---------- eventos ----------
$('#prev').onclick = () => { mes = doIdx(idx(mes) - 1); render(); };
$('#next').onclick = () => { mes = doIdx(idx(mes) + 1); render(); };

$('#grupos').addEventListener('click', e => {
  const t = e.target;
  if (t.dataset.new) abrirDespesa(null, Number(t.dataset.new));
  if (t.dataset.edit) abrirDespesa(dados.despesas.find(d => d.id === t.dataset.edit));
  if (t.dataset.del && confirm('Excluir esta despesa em todos os meses?')) enviar({ action: 'delete', id: t.dataset.del });
});
$('#grupos').addEventListener('change', e => {
  if (e.target.dataset.rec) enviar({ action: 'receita', mes, dia: Number(e.target.dataset.rec), valor: Number(e.target.value) || 0 });
  if (e.target.dataset.pay) enviar({ action: 'pay', id: e.target.dataset.pay, mes, pago: e.target.checked });
});

// formulário de despesa
const dlgD = $('#dlgDespesa'), formD = $('#formDespesa');
let editandoId = null;
function abrirDespesa(d, dia) {
  editandoId = d ? d.id : null;
  $('#dlgTitulo').textContent = d ? 'Editar despesa' : 'Nova despesa';
  formD.reset();
  formD.primeira.value = d ? d.primeira : mes;
  formD.dia.value = String(d ? d.dia : (dia || 5));
  if (d) ['descricao', 'dono', 'valor', 'parcelas', 'obs'].forEach(k => formD[k].value = d[k]);
  dlgD.showModal();
}
$('#btnNova').onclick = () => abrirDespesa(null);
$('#cancelarDesp').onclick = () => dlgD.close();
formD.addEventListener('submit', e => {
  e.preventDefault();
  const f = new FormData(formD);
  const despesa = {
    id: editandoId, descricao: f.get('descricao').trim(), dono: f.get('dono').trim(),
    valor: Number(f.get('valor')), dia: Number(f.get('dia')), primeira: f.get('primeira'),
    parcelas: Number(f.get('parcelas')), obs: f.get('obs').trim()
  };
  dlgD.close();
  mes = despesa.primeira;
  enviar({ action: editandoId ? 'update' : 'add', despesa });
});

// conexão
const dlgC = $('#dlgConfig'), formC = $('#formConfig');
$('#btnConfig').onclick = () => { formC.url.value = cfg.url || ''; formC.token.value = cfg.token || ''; dlgC.showModal(); };
$('#cancelarCfg').onclick = () => dlgC.close();
formC.addEventListener('submit', e => {
  e.preventDefault();
  cfg = { url: formC.url.value.trim(), token: formC.token.value };
  localStorage.setItem('despesas_cfg', JSON.stringify(cfg));
  dlgC.close();
  carregar();
});

// início
if (cfg.url) carregar(); else { render(); aviso('Configure a conexão com a planilha para começar (botão "Conexão").'); }
