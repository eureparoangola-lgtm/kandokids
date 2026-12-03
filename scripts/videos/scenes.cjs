// Cenas dos dois vídeos (texto em português de Angola).
const fs = require("fs");
const manifest = JSON.parse(fs.readFileSync(__dirname + "/shots/manifest.json"));

function inviteHtml() {
  const raw = (manifest.c_import_result.invite || "").replace(/http:\/\/localhost:3000/g, "https://kandokids.vercel.app");
  const esc = raw.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return esc.replace(/(https:\/\/\S+)/g, '<a>$1</a>');
}

// Vídeos verticais (9:16), menos de 1 minuto: só o que mais interessa.
const company = [
  { type: "title", dur: 3.5, title: "Kando Kids para <em>empresas de transporte escolar</em>", sub: "Em 1 minuto." },
  { type: "desktop", dur: 6, title: "Comece grátis", url: "kandokids.vercel.app/registar",
    lines: ["<b>1 viatura e 15 alunos</b>, grátis para sempre", "Sem anúncios"],
    frames: [{ shot: "c_registar", hl: ["btn"], hlAt: 2.2, zoom: 2.1 }] },
  { type: "desktop", dur: 6.5, title: "Importe os alunos do Excel", url: "kandokids.vercel.app/painel/alunos",
    lines: ["Um ficheiro, todos os alunos e encarregados"],
    frames: [{ shot: "c_import_preview", hl: ["table"], zoom: 1.6, hlAt: 0.8 }, { shot: "c_import_result", at: 3.6, hl: ["wa"], zoom: 2.2, hlAt: 0.5 }] },
  { type: "phone", dur: 5.5, title: "Convide os pais por WhatsApp", lines: ["Mensagem pronta, com o link e o código"],
    frames: [{ whatsapp: { from: "Transportes Girassol", html: inviteHtml() } }] },
  { type: "phone", dur: 6, title: "Inicie a viagem", lines: ["Os pais são avisados e veem a viatura <b>no mapa</b>"],
    frames: [{ shot: "a_trip_before", hl: ["start"], hlAt: 0.8 }, { shot: "a_trip_started", at: 2.8, hl: ["gps"], hlAt: 0.4 }] },
  { type: "phone", dur: 6.5, title: "Cartão QR", lines: ["Criança na viatura errada? <b>A app recusa.</b>"],
    frames: [{ shot: "a_scan_wrong", hl: ["alert"], hlAt: 0.8 }, { shot: "a_scan_ok", at: 3.6, hl: ["ok"], hlAt: 0.4 }] },
  { type: "phone", dur: 5.5, title: "Entrega com PIN", lines: ["A criança só é entregue a quem sabe <b>o PIN dos pais</b>"],
    frames: [{ shot: "a_pin", hl: ["pin", "btn"], hlAt: 0.8 }] },
  { type: "phone", dur: 6, title: "Nenhuma criança esquecida", lines: ["A viagem só termina com <b>a viatura vazia</b>"],
    frames: [{ shot: "a_end_before", hl: ["chk"], hlAt: 0.8 }, { shot: "a_end", at: 3.2, hl: ["btn"], hlAt: 0.4 }] },
  { type: "desktop", dur: 5.5, title: "O dia em tempo real", url: "kandokids.vercel.app/painel",
    lines: ["Viagens, crianças a bordo e incidentes"],
    frames: [{ shot: "k_painel", hl: ["stats"], zoom: 1.9, hlAt: 0.8 }] },
  { type: "end", dur: 5, title: "Comece hoje, <em>grátis</em>", sub: "Registe a sua empresa em 2 minutos.", cta: "kandokids.vercel.app/registar" },
];

const parents = [
  { type: "title", dur: 3.5, title: "Kando Kids para <em>pais</em>", sub: "Saiba sempre onde está o seu filho." },
  { type: "phone", dur: 6, title: "Entrou na viatura?", lines: ["Recebe um aviso <b>no momento</b>"],
    push: [{ at: 0.9, title: "Ana está na viatura", body: "Entrou na viatura Autocarro Azul às 06:58." }],
    frames: [{ shot: "p_home_onboard", hl: ["ana"], hlAt: 3.4 }] },
  { type: "phone", dur: 6.5, title: "Mapa em tempo real", lines: ["Veja a viatura a chegar"],
    push: [{ at: 3.2, title: "A viatura está a chegar", body: "Prepare o Miguel à porta: faltam cerca de 3 minutos." }],
    frames: [{ shot: "p_map", hl: ["map"], hlAt: 0.8 }] },
  { type: "phone", dur: 5.5, title: "Não vai hoje?", lines: ["Um toque e a viatura <b>não passa em casa</b>"],
    frames: [{ shot: "p_vai", hl: ["tomorrow"], hlAt: 0.8 }] },
  { type: "phone", dur: 5.5, title: "Fale com a viatura", lines: ["Mensagens diretas com o assistente"],
    frames: [{ shot: "p_chat", hl: ["quick", "send"], hlAt: 0.8 }] },
  { type: "phone", dur: 6, title: "Entrega com o seu PIN", lines: ["Só quem sabe o PIN <b>recebe o seu filho</b>"],
    frames: [{ shot: "p_pin_card", hl: ["card"], hlAt: 0.8 }, { shot: "p_pin", at: 3, hl: ["btn"], hlAt: 0.4 }] },
  { type: "phone", dur: 5.5, title: "Chegou a casa", lines: ["Com a hora e quem o recebeu"],
    push: [{ at: 0.9, title: "Ana chegou a casa", body: "Entregue a Avó Luísa (PIN confirmado)." }],
    frames: [{ shot: "p_notif2", hl: ["home"], hlAt: 3.3 }] },
  { type: "phone", dur: 6, title: "Pague a mensalidade", lines: ["Dados da empresa e aviso de pagamento <b>na app</b>"],
    frames: [{ shot: "p_pag", hl: ["pay"], hlAt: 0.8 }, { shot: "p_pag_sheet", at: 3, hl: ["btn"], hlAt: 0.4 }] },
  { type: "phone", dur: 6.5, title: "Comece em 1 minuto", lines: ["Toque no link que a empresa lhe enviou"],
    frames: [{ whatsapp: { from: "Transportes Girassol", html: inviteHtml() } }, { shot: "p_registo", at: 3.3, hl: ["code", "btn"], hlAt: 0.4 }] },
  { type: "end", dur: 5, title: "O seu filho, <em>sempre na viatura certa</em>",
    sub: "Adicione a Kando Kids ao ecrã principal e ative as notificações.", cta: "Peça o convite à sua empresa de transporte" },
];

module.exports = { company, parents, manifest };
