/**
 * Escalas compartilhadas do Sound-Asaph.
 * Configure FOLDER_ID e ADMIN_PASSWORD nas propriedades do projeto e publique
 * como aplicativo da Web, executando como você e com acesso para qualquer pessoa.
 */
var FILE_NAME = "escala.json";
var INSTRUMENTS = ["Teclado", "Violão", "Guitarra", "Baixo", "Bateria"];
var VOCALS = ["Melodia", "Contralto", "Tenor"];

function doGet() {
  try { return respond_(readSchedule_()); }
  catch (error) { return respond_({ error: "Não foi possível ler a escala: " + error.message }); }
}

function doPost(event) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    if (!event || !event.postData || event.postData.contents.length > 1000000) throw new Error("Requisição inválida ou grande demais.");
    var body = JSON.parse(event.postData.contents);
    var schedule = readSchedule_();
    if (body.action === "register") {
      var member = cleanMember_(body.member);
      if (!member.instruments.length && !member.vocals.length) throw new Error("Escolha ao menos uma função.");
      var index = schedule.members.findIndex(function (item) { return item.id === member.id; });
      if (index >= 0 && !Array.isArray(body.member.vocals) && schedule.members[index].vocals.length > 1) throw new Error("Atualize o aplicativo antes de alterar este perfil.");
      if (index >= 0) schedule.members[index] = member;
      else {
        if (schedule.members.length >= 100) throw new Error("Limite de membros atingido.");
        schedule.members.push(member);
      }
    } else if (body.action === "availability") {
      if (!schedule.members.some(function (item) { return item.id === body.memberId; })) throw new Error("Membro não cadastrado.");
      if (!validDate_(body.date) || typeof body.available !== "boolean") throw new Error("Disponibilidade inválida.");
      var period = schedule.periods[body.date.slice(0, 7)];
      var now = Utilities.formatDate(new Date(), "America/Sao_Paulo", "yyyy-MM-dd");
      if (!period || period.locked || now < period.start || now > period.end) throw new Error("O período de votação está fechado.");
      var day = new Date(body.date + "T12:00:00Z").getUTCDay();
      if (day !== 0 && schedule.dates.indexOf(body.date) < 0) throw new Error("Data não cadastrada.");
      var dates = schedule.availability[body.memberId] || [];
      dates = dates.filter(function (date) { return date !== body.date; });
      if (body.available) dates.push(body.date);
      schedule.availability[body.memberId] = dates.sort();
    } else if (body.action === "addRepertoire") {
      if (!validDate_(body.date) || new Date(body.date + "T12:00:00Z").getUTCDay() !== 0 ||
          ["morning", "evening"].indexOf(body.session) < 0 || !body.entry || typeof body.entry !== "object") throw new Error("Música de repertório inválida.");
      var repertoire = schedule.repertoires[body.date] || { morning: [], evening: [] };
      if (repertoire[body.session].some(function (entry) { return entry.id === body.entry.id; })) throw new Error("A música já está neste turno.");
      repertoire[body.session].push(body.entry);
      schedule.repertoires[body.date] = repertoire;
      schedule = sanitize_(schedule);
    } else if (body.action === "save") {
      var password = PropertiesService.getScriptProperties().getProperty("ADMIN_PASSWORD");
      if (!password || body.password !== password) throw new Error("Senha de líder incorreta ou não configurada.");
      if (body.expectedVersion !== schedule.version) throw new Error("A escala mudou em outro aparelho. Atualize e tente novamente.");
      var version = schedule.version;
      if (body.schedule && body.schedule.repertoires === undefined) body.schedule.repertoires = schedule.repertoires;
      schedule = sanitize_(body.schedule);
      schedule.version = version;
    } else {
      throw new Error("Ação inválida.");
    }
    schedule.version++;
    writeSchedule_(schedule);
    return respond_(schedule);
  } catch (error) {
    return respond_({ error: error.message || String(error) });
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function respond_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
function validDate_(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  var parsed = new Date(value + "T12:00:00Z");
  return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
function cleanDates_(dates) {
  return Array.from(new Set((Array.isArray(dates) ? dates : []).filter(validDate_))).sort().slice(0, 400);
}
function cleanMember_(member) {
  if (!member || typeof member.id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(member.id) ||
      typeof member.name !== "string" || !member.name.trim() || member.name.trim().length > 80) throw new Error("Membro inválido.");
  if (member.instruments !== undefined && !Array.isArray(member.instruments)) throw new Error("Instrumentos inválidos.");
  if (member.vocal !== undefined && typeof member.vocal !== "string") throw new Error("Vocal inválido.");
  if (member.vocals !== undefined && !Array.isArray(member.vocals)) throw new Error("Vocais inválidos.");
  var legacy = typeof member.role === "string" ? member.role.split(/[,;+]/).map(function (item) { return item.trim().toLowerCase(); }) : [];
  var instruments = Array.isArray(member.instruments) ? member.instruments : INSTRUMENTS.filter(function (item) { return legacy.indexOf(item.toLowerCase()) >= 0; });
  var vocals = Array.isArray(member.vocals) ? member.vocals : (typeof member.vocal === "string" ? (member.vocal ? [member.vocal] : []) : VOCALS.filter(function (item) { return legacy.indexOf(item.toLowerCase()) >= 0; }));
  if (instruments.some(function (item) { return INSTRUMENTS.indexOf(item) < 0; }) ||
      vocals.some(function (item) { return VOCALS.indexOf(item) < 0; })) throw new Error("Funções inválidas.");
  var result = { id: member.id, name: member.name.trim(), instruments: Array.from(new Set(instruments)), vocals: Array.from(new Set(vocals)) };
  if (typeof member.role === "string" && member.role) result.role = member.role.slice(0, 80);
  return result;
}
function sanitize_(input) {
  if (!input || typeof input !== "object") throw new Error("Escala inválida.");
  var members = (Array.isArray(input.members) ? input.members : []).map(cleanMember_);
  if (members.length > 100) throw new Error("Limite de membros atingido.");
  var ids = {};
  members.forEach(function (member) {
    if (ids[member.id]) throw new Error("Membro duplicado.");
    ids[member.id] = true;
  });
  var availability = {};
  Object.keys(input.availability || {}).forEach(function (id) {
    if (ids[id]) availability[id] = cleanDates_(input.availability[id]);
  });
  var assignments = {};
  Object.keys(input.assignments || {}).forEach(function (date) {
    if (validDate_(date) && Array.isArray(input.assignments[date])) {
      assignments[date] = Array.from(new Set(input.assignments[date].filter(function (id) { return ids[id]; })));
    }
  });
  var periods = {};
  Object.keys(input.periods || {}).forEach(function (month) {
    var period = input.periods[month];
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && period &&
        validDate_(period.start) && validDate_(period.end) && period.start <= period.end) {
      periods[month] = { start: period.start, end: period.end, locked: period.locked === true };
    }
  });
  var repertoires = {};
  if (input.repertoires !== undefined && (!input.repertoires || typeof input.repertoires !== "object" || Array.isArray(input.repertoires))) throw new Error("Repertórios inválidos.");
  Object.keys(input.repertoires || {}).forEach(function (date) {
    var repertoire = input.repertoires[date];
    if (!validDate_(date) || new Date(date + "T12:00:00Z").getUTCDay() !== 0 || !repertoire || typeof repertoire !== "object") throw new Error("Data de repertório inválida.");
    var clean = {};
    ["morning", "evening"].forEach(function (session) {
      var entries = repertoire[session] || [];
      if (!Array.isArray(entries) || entries.length > 200) throw new Error("Lista de repertório inválida.");
      var seen = {};
      clean[session] = entries.map(function (entry) {
        if (!entry || typeof entry.id !== "string" || !entry.id || entry.id.length > 500 ||
            !Number.isSafeInteger(entry.transpose) || Math.abs(entry.transpose) > 10000 ||
            !Number.isSafeInteger(entry.capo) || entry.capo < 0 || entry.capo > 12 || seen[entry.id]) throw new Error("Música de repertório inválida.");
        seen[entry.id] = true;
        return { id: entry.id, transpose: entry.transpose, capo: entry.capo };
      });
    });
    repertoires[date] = clean;
  });
  return { version: Number.isSafeInteger(input.version) && input.version >= 0 ? input.version : 0,
    members: members, dates: cleanDates_(input.dates), availability: availability, assignments: assignments, periods: periods, repertoires: repertoires };
}
function findFile_() {
  var id = PropertiesService.getScriptProperties().getProperty("FOLDER_ID");
  if (!id) throw new Error("Configure FOLDER_ID nas propriedades do script.");
  var folder = DriveApp.getFolderById(id);
  var files = folder.getFilesByName(FILE_NAME);
  return { folder: folder, file: files.hasNext() ? files.next() : null };
}
function readSchedule_() {
  var found = findFile_();
  if (!found.file) return sanitize_({});
  return sanitize_(JSON.parse(found.file.getBlob().getDataAsString("UTF-8")));
}
function writeSchedule_(schedule) {
  var found = findFile_();
  var content = JSON.stringify(schedule, null, 2);
  if (found.file) found.file.setContent(content);
  else found.folder.createFile(FILE_NAME, content, MimeType.PLAIN_TEXT);
}
