/**
 * Escalas compartilhadas do Sound-Asaph.
 * Configure FOLDER_ID, SPREADSHEET_ID, ADMIN_PASSWORD e LEADER_NAME nas propriedades do
 * projeto e publique como aplicativo da Web, executando como você e com acesso
 * para qualquer pessoa.
 */
var FILE_NAME = "escala.json";
var PERSONAL_FILE_NAME = "repertorios-pessoais.json";
var USERS_SHEET_NAME = "Usuarios";
var USERS_SHEET_HEADERS_V1 = ["Nome.Sobrenome", "Nome exibido", "Versão", "Perfil", "Instrumentos (JSON)", "Vocais (JSON)", "ID do perfil", "Repertórios (JSON)"];
var USERS_SHEET_HEADERS_V2 = USERS_SHEET_HEADERS_V1.concat(["Ativo"]);
var USERS_SHEET_HEADERS_V3 = USERS_SHEET_HEADERS_V2.concat(["Avisos de votação (JSON)"]);
var USERS_SHEET_HEADERS_V4 = USERS_SHEET_HEADERS_V3.concat(["E-mail Google"]);
var USERS_SHEET_HEADERS = USERS_SHEET_HEADERS_V4.concat(["Foto do perfil"]);
var INSTRUMENTS = ["Teclado", "Violão", "Guitarra", "Guitarra base", "Baixo", "Bateria", "Flauta"];
var VOCALS = ["Melodia", "Contralto", "Tenor"];

function doGet(event) {
  try {
    if (event && event.parameter && event.parameter.action === "capabilities") {
      var props = PropertiesService.getScriptProperties();
      return respond_({ fixedRoles: true, uniqueLeader: !!(props.getProperty("LEADER_ID") || props.getProperty("LEADER_NAME")), multipleLeaders: true, sharedPlanning: true, rehearsalPlanning: true, votingPromptAccounts: true, morningPolicy: true, googleRegistration: true, profilePhotos: true, googlePhotoImport: true });
    }
    if (event && event.parameter && event.parameter.action === "audioFile") {
      return respond_({ id: findAudioFile_(event.parameter.path) });
    }
    if (event && event.parameter && event.parameter.action === "personalRepertoire") {
      var lock = LockService.getScriptLock();
      try {
        lock.waitLock(15000);
        return respond_(readPersonalAccount_(event.parameter.name));
      } finally {
        if (lock.hasLock()) lock.releaseLock();
      }
    }
    return respond_(publicSchedule_(readSchedule_(), event && event.parameter && event.parameter.memberId));
  }
  catch (error) { return respond_({ error: "Não foi possível ler os dados: " + error.message }); }
}

function findAudioFile_(relativePath) {
  var folderId = PropertiesService.getScriptProperties().getProperty("AUDIO_FOLDER_ID");
  if (!folderId) throw new Error("Configure AUDIO_FOLDER_ID nas propriedades do script.");
  if (typeof relativePath !== "string" || relativePath.length > 2000 ||
      !/\.(mp3|m4a|mp4|mpeg|ogg|wav)$/i.test(relativePath)) throw new Error("Caminho de áudio inválido.");
  var parts = relativePath.split("/");
  if (parts.some(function (part) { return !part || part === "." || part === ".." || /[\u0000-\u001f\\]/.test(part); })) {
    throw new Error("Caminho de áudio inválido.");
  }
  var folder = DriveApp.getFolderById(folderId);
  if (parts.length > 1 && parts[0].normalize("NFC") === folder.getName().normalize("NFC")) parts.shift();
  var fileName = parts.pop();
  parts.forEach(function (part) {
    var matches = folder.getFoldersByName(part);
    if (!matches.hasNext()) throw new Error("Pasta do áudio não encontrada: " + part);
    folder = matches.next();
    if (matches.hasNext()) throw new Error("Há pastas duplicadas com o nome: " + part);
  });
  var files = folder.getFilesByName(fileName);
  if (!files.hasNext()) throw new Error("Arquivo de áudio não encontrado: " + fileName);
  var file = files.next();
  if (files.hasNext()) throw new Error("Há arquivos duplicados com o nome: " + fileName);
  return file.getId();
}

function verifyGoogleLogin_(idToken) {
  if (typeof idToken !== "string" || !idToken) throw new Error("Login do Google não enviado.");
  var clientId = PropertiesService.getScriptProperties().getProperty("GOOGLE_CLIENT_ID");
  if (!clientId) throw new Error("Configure GOOGLE_CLIENT_ID nas propriedades do script.");
  var response = UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(idToken), { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) throw new Error("A confirmação do Google expirou ou não pôde ser verificada. Confirme a conta novamente.");
  var payload = JSON.parse(response.getContentText());
  if (payload.aud !== clientId) throw new Error("Login do Google configurado para outro aplicativo.");
  if (payload.email_verified !== true && payload.email_verified !== "true") throw new Error("O e-mail do Google não foi verificado.");
  if (["accounts.google.com", "https://accounts.google.com"].indexOf(payload.iss) < 0) throw new Error("Emissor do login inválido.");
  return { email: String(payload.email).toLowerCase(), name: payload.name ? String(payload.name) : "",
    googleId: String(payload.sub || ""), picture: typeof payload.picture === "string" ? payload.picture : "",
    expiresAt: Number(payload.exp) || 0 };
}

function googleProfilePhoto_(picture) {
  if (!picture) return "";
  if (!/^https:\/\/lh[3-6]\.googleusercontent\.com\/[^\s?#]+$/.test(picture)) throw new Error("Endereço da foto do Google inválido.");
  var url = /=s\d+(?:-c)?$/.test(picture) ? picture.replace(/=s\d+(?:-c)?$/, "=s96-c") : picture + "=s96-c";
  var response = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: false });
  if (response.getResponseCode() !== 200) throw new Error("Não foi possível obter a foto do Google.");
  var blob = response.getBlob();
  var type = String(blob.getContentType()).toLowerCase().split(";")[0];
  if (["image/jpeg", "image/png", "image/webp"].indexOf(type) < 0) throw new Error("Formato da foto do Google não suportado.");
  var photo = "data:" + type + ";base64," + Utilities.base64Encode(blob.getBytes());
  if (photo.length > 16000) throw new Error("A foto do Google é grande demais.");
  return photo;
}

function doPost(event) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    if (!event || !event.postData || event.postData.contents.length > 1000000) throw new Error("Requisição inválida ou grande demais.");
    var body = JSON.parse(event.postData.contents);
    if (body.action === "googleLogin" || body.action === "googleRegister" || body.action === "googlePhotoImport") {
      var googleAccount = verifyGoogleLogin_(body.idToken);
      var accounts = readPersonalAccounts_();
      var account = accounts.find(function (item) {
        var email = item.email || (item.profile && item.profile.email) || "";
        return email.toLowerCase() === googleAccount.email;
      });
      var photoWarning = "";
      if (account && !account.active) throw new Error("Cadastro desativado. Peça à liderança para reativá-lo.");
      if (body.action === "googlePhotoImport") {
        if (!account || !account.profile || account.profile.id !== body.profileId) throw new Error("A conta Google não corresponde ao perfil.");
        if (["admin", "subleader"].indexOf(account.profile.role) >= 0) requireManagerToken_(account, body.leaderToken);
        try {
          var requestedPhoto = googleProfilePhoto_(googleAccount.picture);
          if (!requestedPhoto) photoWarning = "O Google não forneceu uma foto. Você pode enviar uma no perfil.";
        } catch (photoError) {
          photoWarning = "Não foi possível importar a foto do Google. Você pode enviar uma no perfil.";
          console.error(photoWarning + " " + photoError.message);
        }
        if (requestedPhoto) {
          account.profile.photo = requestedPhoto;
          delete account.profile.photoRemoved;
          account.version++;
          writePersonalAccounts_(accounts);
        }
        return respond_({ email: googleAccount.email, account: account, expiresAt: googleAccount.expiresAt, photoWarning: photoWarning });
      }
      if (body.action === "googleRegister") {
        if (account && account.profile) throw new Error("Este e-mail já possui cadastro. Entre novamente.");
        if (!body.profile || !validRegistrationName_(body.profile.name)) throw new Error("Use o formato Nome.Sobrenome para cadastrar seu nome.");
        var nameKey = personalName_(body.profile.name);
        if (accounts.some(function (item) { return item !== account && item.name === nameKey; })) {
          throw new Error("Já existe um cadastro com esse nome. Escolha outro nome.");
        }
        var profile = cleanPersonalProfile_({
          id: Utilities.getUuid(), name: body.profile.name, role: "member",
          instruments: body.profile.instruments, vocals: body.profile.vocals, email: googleAccount.email,
          photo: body.profile.photo, photoRemoved: body.profile.photo === ""
        }, nameKey);
        if (!account) {
          if (accounts.length >= 1000) throw new Error("Limite de repertórios pessoais atingido.");
          account = { version: 0, repertoires: {}, active: true, votingPromptMonths: [] };
          accounts.push(account);
        }
        account.name = nameKey;
        account.profile = profile;
        account.email = googleAccount.email;
        account.version++;
      }
      var needsPhotoImport = !!(account && account.profile && !account.profile.photo && !account.profile.photoRemoved &&
        googleAccount.picture && ["admin", "subleader"].indexOf(account.profile.role) >= 0 && !body.leaderToken);
      if (account && account.profile && !account.profile.photo && !account.profile.photoRemoved && !needsPhotoImport) {
        if (googleAccount.picture && ["admin", "subleader"].indexOf(account.profile.role) >= 0) requireManagerToken_(account, body.leaderToken);
        try {
          var googlePhoto = googleProfilePhoto_(googleAccount.picture);
          if (googlePhoto) {
            account.profile.photo = googlePhoto;
            if (body.action !== "googleRegister") account.version++;
          } else photoWarning = "O Google não forneceu uma foto. Você pode enviar uma no perfil.";
        } catch (photoError) {
          photoWarning = "Não foi possível importar a foto do Google. Você pode enviar uma no perfil.";
          console.error(photoWarning);
        }
      }
      if (body.action === "googleRegister" || (account && account.profile && googlePhoto)) writePersonalAccounts_(accounts);
      return respond_({
        email: googleAccount.email,
        name: googleAccount.name,
        account: account || null,
        expiresAt: googleAccount.expiresAt,
        photoWarning: photoWarning,
        needsPhotoImport: needsPhotoImport
      });
    }
    if (body.action === "schedulePhotos") {
      if (!Array.isArray(body.memberIds) || body.memberIds.length > 100 ||
          body.memberIds.some(function (id) { return typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(id); })) {
        throw new Error("Lista de integrantes inválida.");
      }
      var photoIds = new Set(body.memberIds);
      var photos = {};
      readPersonalAccounts_().forEach(function (item) {
        if (item.active && item.profile && item.profile.photo && photoIds.has(item.profile.id)) {
          photos[item.profile.id] = item.profile.photo;
        }
      });
      return respond_({ photos: photos });
    }
    if (body.action === "leaderLogin") {
      if (!uniqueLeaderEnabled_()) throw new Error("Configure LEADER_NAME nas propriedades do script.");
      var loginKey = personalName_(body.name);
      var leaderAccount = readPersonalAccounts_().find(function (account) {
        return account.name === loginKey && account.profile && ["admin", "subleader"].indexOf(account.profile.role) >= 0 && account.active;
      });
      if (!leaderAccount) throw new Error("Cadastro de líder ou sublíder não encontrado ou inativo.");
      requireAdminPassword_(body.password);
      return respond_({ token: leaderToken_(leaderAccount.profile.id) });
    }
    if (["adminListUsers", "adminUpdateUser", "adminSetUserActive"].indexOf(body.action) >= 0) {
      if (uniqueLeaderEnabled_()) requireManager_(body);
      else requireAdminPassword_(body.password);
      if (body.action === "adminListUsers") return respond_({ users: listAdminUsers_() });
      return respond_(manageAdminUser_(body));
    }
    if (body.action === "adminCreateUser") {
      requireManager_(body);
      return respond_(createAdminUser_(body));
    }
    if (body.action === "adminSendInvites") {
      requireManager_(body);
      return respond_(sendTeamInvites_(body));
    }
    if (body.action === "adminResetAccounts") {
      requireManager_(body);
      return respond_(resetAccountsAndImportEmails_(body));
    }
    if (body.action === "personalRename") return respond_(renamePersonalAccount_(body));
    if (["personalSet", "personalRemove", "personalImportShared", "personalProfile", "personalVotingPrompt"].indexOf(body.action) >= 0) {
      return respond_(updatePersonalRepertoire_(body));
    }
    if (body.action === "adminGetPlanning") {
      requireManager_(body);
      return respond_(readSchedule_());
    }
    var managerResponse = false;
    var repertoireUpdates = null;
    if (body.actor !== undefined) {
      requireManager_(body);
      managerResponse = true;
    }
    var schedule = readSchedule_();
    if (body.action === "register") {
      var member = cleanMember_(body.member);
      var existingIndex = schedule.members.findIndex(function (item) { return item.id === member.id; });
      if (!validRegistrationName_(member.name) &&
          !(existingIndex >= 0 && personalName_(schedule.members[existingIndex].name) === personalName_(member.name))) {
        throw new Error("Use o formato Nome.Sobrenome para cadastrar seu nome.");
      }
      var registeredAccount = readPersonalAccounts_().find(function (account) {
        return account.profile && account.profile.id === member.id;
      });
      if (registeredAccount && registeredAccount.active === false) throw new Error("Este cadastro foi desativado pelo líder.");
      if (registeredAccount && personalName_(registeredAccount.profile.name) !== personalName_(member.name)) {
        throw new Error("O nome deste perfil foi alterado pelo líder. Atualize o cadastro antes de entrar na escala.");
      }
      if (!member.instruments.length && !member.vocals.length) throw new Error("Escolha ao menos uma função.");
      var index = existingIndex;
      if (index >= 0 && !Array.isArray(body.member.vocals) && schedule.members[index].vocals.length > 1) throw new Error("Atualize o aplicativo antes de alterar este perfil.");
      if (index >= 0) schedule.members[index] = member;
      else {
        if (schedule.members.length >= 100) throw new Error("Limite de membros atingido.");
        schedule.members.push(member);
      }
    } else if (body.action === "availability" || body.action === "availabilitySession") {
      if (!schedule.members.some(function (item) { return item.id === body.memberId; })) throw new Error("Membro não cadastrado.");
      if (!validDate_(body.date) || typeof body.available !== "boolean") throw new Error("Disponibilidade inválida.");
      if (body.action === "availabilitySession" && ["morning", "evening"].indexOf(body.session) < 0) throw new Error("Turno inválido.");
      var period = schedule.periods[body.date.slice(0, 7)];
      var now = Utilities.formatDate(new Date(), "America/Sao_Paulo", "yyyy-MM-dd");
      if (!period || period.locked || period.votingClosed || now < period.start || now > period.end) throw new Error("O período de votação está fechado.");
      var day = new Date(body.date + "T12:00:00Z").getUTCDay();
      if (day !== 0 && schedule.dates.indexOf(body.date) < 0) throw new Error("Data não cadastrada.");
      if (body.action === "availabilitySession" && !sessionEnabled_(schedule, body.date, body.session)) throw new Error("Este turno não está ativo nesta data.");
      if (body.action === "availability" && !sessionEnabled_(schedule, body.date, "morning") && !sessionEnabled_(schedule, body.date, "evening")) {
        throw new Error("Não há escala ativa nesta data.");
      }
      var sessionVotes = body.action === "availabilitySession" ?
        (schedule.availabilityBySession[body.memberId] || { morning: [], evening: [] }) : null;
      var dates = sessionVotes ? sessionVotes[body.session] : (schedule.availability[body.memberId] || []);
      dates = dates.filter(function (date) { return date !== body.date; });
      if (body.available) dates.push(body.date);
      if (dates.length > 400) throw new Error("Limite de datas de disponibilidade atingido.");
      if (sessionVotes) {
        sessionVotes[body.session] = dates.sort();
        schedule.availabilityBySession[body.memberId] = sessionVotes;
      } else schedule.availability[body.memberId] = dates.sort();
    } else if (body.action === "addRepertoire") {
      if (!validDate_(body.date) || new Date(body.date + "T12:00:00Z").getUTCDay() !== 0 ||
          ["morning", "evening"].indexOf(body.session) < 0 || !body.entry || typeof body.entry !== "object") throw new Error("Música de repertório inválida.");
      if (schedule.periods[body.date.slice(0, 7)] && !sessionEnabled_(schedule, body.date, body.session)) throw new Error("Este turno não está ativo nesta data.");
      var repertoire = schedule.repertoires[body.date] || { morning: [], evening: [] };
      if (repertoire[body.session].some(function (entry) { return entry.id === body.entry.id; })) throw new Error("A música já está neste turno.");
      repertoire[body.session].push(body.entry);
      schedule.repertoires[body.date] = repertoire;
      schedule = sanitize_(schedule);
    } else if (body.action === "save") {
      if (uniqueLeaderEnabled_()) requireManager_(body);
      else requireAdminPassword_(body.password);
      if (body.expectedVersion !== schedule.version) throw new Error("A escala mudou em outro aparelho. Atualize e tente novamente.");
      var version = schedule.version;
      if (body.schedule && body.schedule.repertoires === undefined) body.schedule.repertoires = schedule.repertoires;
      if (body.schedule) {
        if (body.schedule.morningEnabled === undefined) body.schedule.morningEnabled = schedule.morningEnabled;
        if (typeof body.schedule.morningEnabled !== "boolean") throw new Error("Configuração da manhã inválida.");
        if (body.schedule.morningEnabled !== schedule.morningEnabled && uniqueLeaderEnabled_()) {
          requireLeader_(requireManager_(body), body.leaderToken);
        }
        if (body.schedule.morningEnabled !== schedule.morningEnabled) {
          var todayForMorning = Utilities.formatDate(new Date(), "America/Sao_Paulo", "yyyy-MM-dd");
          var publishedMorning = Object.keys(schedule.occupations).some(function (date) {
            var existingPeriod = schedule.periods[date.slice(0, 7)];
            return date >= todayForMorning && existingPeriod && existingPeriod.locked && existingPeriod.followMorningSetting &&
              schedule.dates.indexOf(date) < 0 && !fifthSunday_(date) && schedule.occupations[date].morning.length > 0;
          });
          if (publishedMorning) throw new Error("Reabra os planejamentos publicados com integrantes na manhã antes de alterar o turno. Depois, publique novamente.");
        }
        var legacyPlanning = ["availabilityBySession", "occupations", "sharedSongs", "songLinks"].some(function (field) {
          return body.schedule[field] === undefined;
        });
        if (legacyPlanning) {
          ["availability", "assignments"].forEach(function (field) {
            if (body.schedule[field] === undefined) body.schedule[field] = schedule[field];
            else if (body.schedule[field] && typeof body.schedule[field] === "object" && !Array.isArray(body.schedule[field])) {
              Object.keys(schedule[field]).forEach(function (key) {
                if (!Object.prototype.hasOwnProperty.call(body.schedule[field], key)) {
                  Object.defineProperty(body.schedule[field], key, { value: schedule[field][key], enumerable: true, writable: true, configurable: true });
                }
              });
              if (body.schedule.repertoires && typeof body.schedule.repertoires === "object" && !Array.isArray(body.schedule.repertoires)) {
                Object.keys(schedule.repertoires).forEach(function (date) {
                  var period = schedule.periods[date.slice(0, 7)];
                  if ((!period || !period.locked) && !Object.prototype.hasOwnProperty.call(body.schedule.repertoires, date)) {
                    body.schedule.repertoires[date] = schedule.repertoires[date];
                  }
                });
              }
            }
          });
        }
        ["availabilityBySession", "occupations", "sharedSongs", "songLinks"].forEach(function (field) {
          if (body.schedule[field] === undefined) body.schedule[field] = schedule[field];
        });
        if (body.schedule.sharedSongTransposes === undefined) body.schedule.sharedSongTransposes = schedule.sharedSongTransposes;
        if (body.schedule.programDetails === undefined) body.schedule.programDetails = schedule.programDetails || {};
        if (body.schedule.rehearsalTimes === undefined) {
          body.schedule.rehearsalTimes = {};
          cleanDates_(body.schedule.dates).forEach(function (date) {
            if (schedule.rehearsalTimes[date]) body.schedule.rehearsalTimes[date] = schedule.rehearsalTimes[date];
          });
        }
        Object.keys(body.schedule.periods || {}).forEach(function (month) {
          var next = body.schedule.periods[month];
          var previous = schedule.periods[month];
          if (!next || typeof next !== "object") return;
          next.followMorningSetting = previous ? previous.followMorningSetting === true : true;
          if (next.votingClosed === undefined) next.votingClosed = previous ? previous.votingClosed : false;
          if (next.locked === true && next.votingClosed !== true && !(previous && previous.locked)) {
            throw new Error("Encerre a votação antes de publicar a escala.");
          }
        });
        var removedDates = schedule.dates.filter(function (date) {
          return cleanDates_(body.schedule.dates).indexOf(date) < 0 && new Date(date + "T12:00:00Z").getUTCDay() !== 0;
        });
        removeDates_(body.schedule, removedDates);
      }
      if (body.schedule && body.schedule.dateDescriptions === undefined) {
        body.schedule.dateDescriptions = {};
        cleanDates_(body.schedule.dates).forEach(function (date) {
          if (schedule.dateDescriptions[date]) body.schedule.dateDescriptions[date] = schedule.dateDescriptions[date];
        });
      }
      var previousSchedule = schedule;
      schedule = sanitize_(body.schedule);
      validateDisabledTurns_(previousSchedule, schedule);
      schedule.dates.forEach(function (date) {
        if (previousSchedule.dates.indexOf(date) < 0 && !schedule.rehearsalTimes[date]) {
          throw new Error("Informe o horário de pelo menos um turno da data especial.");
        }
      });
      Object.keys(schedule.periods).forEach(function (month) {
        var previous = previousSchedule.periods[month];
        if (schedule.periods[month].locked && !(previous && previous.locked)) {
          if (schedule.dates.some(function (date) { return date.slice(0, 7) === month && !schedule.rehearsalTimes[date]; })) {
            throw new Error("Informe os horários de todas as datas especiais antes de publicar.");
          }
        }
      });
      var publishedMonths = Object.keys(schedule.periods).filter(function (month) {
        return schedule.periods[month].locked && !(previousSchedule.periods[month] && previousSchedule.periods[month].locked);
      });
      if (publishedMonths.length) repertoireUpdates = preparePublishedRepertoires_(schedule, publishedMonths);
      schedule.version = version;
      managerResponse = true;
    } else {
      throw new Error("Ação inválida.");
    }
    schedule.version++;
    if (repertoireUpdates && repertoireUpdates.changed) {
      try {
        writePersonalAccounts_(repertoireUpdates.updated);
        SpreadsheetApp.flush();
        writeSchedule_(schedule);
      } catch (error) {
        try { writePersonalAccounts_(repertoireUpdates.original); SpreadsheetApp.flush(); }
        catch (restoreError) { throw new Error("Falha ao publicar e ao restaurar os repertórios. Confira a escala e a planilha: " + error.message + "; " + restoreError.message); }
        throw new Error("Falha ao publicar; os repertórios foram restaurados. Confira a escala antes de tentar novamente: " + error.message);
      }
    } else writeSchedule_(schedule);
    return respond_(managerResponse ? schedule : publicSchedule_(schedule, body.action === "register" ? member.id : body.memberId));
  } catch (error) {
    return respond_({ error: error.message || String(error) });
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function preparePublishedRepertoires_(schedule, months) {
  var original = readPersonalAccounts_();
  var updated = JSON.parse(JSON.stringify(original));
  var changed = false;
  Object.keys(schedule.occupations).forEach(function (date) {
    if (months.indexOf(date.slice(0, 7)) < 0) return;
    ["morning", "evening"].forEach(function (session) {
      if (!sessionEnabled_(schedule, date, session)) return;
      var ids = schedule.sharedSongs[date] ? schedule.sharedSongs[date][session] : [];
      var tones = schedule.sharedSongTransposes[date] ? schedule.sharedSongTransposes[date][session] : {};
      var entries = ids.map(function (id) {
        return { id: id, transpose: Object.prototype.hasOwnProperty.call(tones, id) ? tones[id] : 0, capo: 0 };
      });
      schedule.occupations[date][session].forEach(function (occupation) {
        var account = updated.find(function (item) { return item.profile && item.profile.id === occupation.memberId && item.active; });
        if (!account) throw new Error("Não foi encontrado cadastro ativo para um integrante escalado. Confira a equipe antes de publicar.");
        var day = account.repertoires[date] || { morning: [], evening: [] };
        day[session] = entries.map(function (entry) { return { id: entry.id, transpose: entry.transpose, capo: entry.capo }; });
        account.repertoires[date] = day;
        account.repertoires = sanitize_({ repertoires: account.repertoires }).repertoires;
        account.version++;
        changed = true;
      });
    });
  });
  return { original: original, updated: updated, changed: changed };
}

function respond_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
function requireAdminPassword_(password) {
  var expected = PropertiesService.getScriptProperties().getProperty("ADMIN_PASSWORD");
  if (!expected || password !== expected) throw new Error("Senha de líder incorreta ou não configurada.");
}
function uniqueLeaderEnabled_() {
  var properties = PropertiesService.getScriptProperties();
  return !!(properties.getProperty("LEADER_ID") || properties.getProperty("LEADER_NAME"));
}
function leaderToken_(id) {
  var password = PropertiesService.getScriptProperties().getProperty("ADMIN_PASSWORD");
  if (!password) throw new Error("Configure ADMIN_PASSWORD nas propriedades do script.");
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature("sound-asaph-leader:" + id, password));
}
function requireLeader_(account, token) {
  if (!account || !account.active || !account.profile || account.profile.role !== "admin" ||
      typeof token !== "string" || token !== leaderToken_(account.profile.id)) throw new Error("Acesso exclusivo do líder. Entre novamente com a senha.");
}
function requireManagerToken_(account, token) {
  if (!account || !account.active || !account.profile ||
      ["admin", "subleader"].indexOf(account.profile.role) < 0 ||
      typeof token !== "string" || token !== leaderToken_(account.profile.id)) {
    throw new Error("Acesso exclusivo do líder ou sublíder. Entre novamente com a senha.");
  }
}
function requireManager_(body) {
  if (!uniqueLeaderEnabled_()) throw new Error("Configure LEADER_NAME nas propriedades do script.");
  var key = personalName_(body.actor);
  var account = readPersonalAccounts_().find(function (item) { return item.name === key; });
  if (!account || !account.active || !account.profile || ["admin", "subleader"].indexOf(account.profile.role) < 0) {
    throw new Error("Somente líder ou sublíder pode realizar esta ação.");
  }
  requireManagerToken_(account, body.leaderToken);
  return account;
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
function objectMap_(value, label) {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length > 4000) throw new Error(label + " inválido.");
  return value;
}
function songId_(id) {
  return typeof id === "string" && id.length > 0 && id.length <= 500 && !/[\u0000-\u001f]/.test(id);
}
function publicSchedule_(schedule, memberId) {
  var result = JSON.parse(JSON.stringify(schedule));
  result.availability = Object.create(null);
  result.availabilityBySession = Object.create(null);
  if (typeof memberId === "string" && Object.prototype.hasOwnProperty.call(schedule.availability, memberId)) result.availability[memberId] = schedule.availability[memberId];
  if (typeof memberId === "string" && Object.prototype.hasOwnProperty.call(schedule.availabilityBySession, memberId)) result.availabilityBySession[memberId] = schedule.availabilityBySession[memberId];
  var publishedSongs = Object.create(null);
  ["assignments", "occupations", "sharedSongs", "sharedSongTransposes", "repertoires", "programDetails"].forEach(function (field) {
    Object.keys(result[field]).forEach(function (date) {
      var period = schedule.periods[date.slice(0, 7)];
      if (!period || !period.locked) delete result[field][date];
    });
  });
  Object.keys(result.sharedSongs).forEach(function (date) {
    ["morning", "evening"].forEach(function (session) {
      result.sharedSongs[date][session].forEach(function (id) { publishedSongs[id] = true; });
    });
  });
  Object.keys(schedule.repertoires).forEach(function (date) {
    var period = schedule.periods[date.slice(0, 7)];
    if (period && period.locked) ["morning", "evening"].forEach(function (session) {
      schedule.repertoires[date][session].forEach(function (entry) { publishedSongs[entry.id] = true; });
    });
  });
  Object.keys(result.songLinks).forEach(function (id) {
    if (!publishedSongs[id]) delete result.songLinks[id];
  });
  return result;
}
function removeDates_(schedule, dates) {
  ["availability", "availabilityBySession"].forEach(function (field) {
    Object.keys(schedule[field] || {}).forEach(function (id) {
      var votes = schedule[field][id];
      if (field === "availability" && Array.isArray(votes)) {
        schedule[field][id] = votes.filter(function (date) { return dates.indexOf(date) < 0; });
      } else if (field === "availabilityBySession" && votes && typeof votes === "object") {
        ["morning", "evening"].forEach(function (session) {
          if (Array.isArray(votes[session])) votes[session] = votes[session].filter(function (date) { return dates.indexOf(date) < 0; });
        });
      }
    });
  });
  ["assignments", "occupations", "sharedSongs", "sharedSongTransposes", "rehearsalTimes", "programDetails"].forEach(function (field) {
    dates.forEach(function (date) { if (schedule[field]) delete schedule[field][date]; });
  });
}
function fifthSunday_(date) {
  return validDate_(date) && new Date(date + "T12:00:00Z").getUTCDay() === 0 && Number(date.slice(8, 10)) >= 29;
}
function sessionEnabled_(schedule, date, session) {
  if (schedule.dates.indexOf(date) >= 0) {
    var times = schedule.rehearsalTimes[date];
    return !times || !!times[session];
  }
  if (fifthSunday_(date)) return false;
  if (session === "morning") {
    var period = schedule.periods[date.slice(0, 7)];
    return period && !period.followMorningSetting ? true : schedule.morningEnabled === true;
  }
  return session === "evening";
}
function validateDisabledTurns_(previous, next) {
  var activeIds = next.members.map(function (member) { return member.id; });
  function removedSpecial(date) {
    return previous.dates.indexOf(date) >= 0 && next.dates.indexOf(date) < 0 && new Date(date + "T12:00:00Z").getUTCDay() !== 0;
  }
  activeIds.forEach(function (id) {
    ["morning", "evening"].forEach(function (session) {
      function disabledVotes(source) {
        var dates = source.availabilityBySession[id] ? source.availabilityBySession[id][session] : [];
        return dates.filter(function (date) { return !removedSpecial(date) && !sessionEnabled_(next, date, session); }).sort();
      }
      if (JSON.stringify(disabledVotes(previous)) !== JSON.stringify(disabledVotes(next))) {
        throw new Error("Não é possível alterar votos de um turno desativado.");
      }
    });
  });
  ["occupations", "sharedSongs", "sharedSongTransposes"].forEach(function (field) {
    var dates = Array.from(new Set(Object.keys(previous[field]).concat(Object.keys(next[field]))));
    dates.forEach(function (date) {
      if (removedSpecial(date)) return;
      ["morning", "evening"].forEach(function (session) {
        if (sessionEnabled_(next, date, session)) return;
        var empty = field === "sharedSongTransposes" ? {} : [];
        var before = previous[field][date] ? previous[field][date][session] : empty;
        var after = next[field][date] ? next[field][date][session] : empty;
        if (field === "occupations") before = before.filter(function (item) { return activeIds.indexOf(item.memberId) >= 0; });
        if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error("Não é possível alterar dados de um turno desativado.");
      });
    });
  });
}
function sanitize_(input) {
  if (!input || typeof input !== "object") throw new Error("Escala inválida.");
  if (input.morningEnabled !== undefined && typeof input.morningEnabled !== "boolean") throw new Error("Configuração da manhã inválida.");
  var members = (Array.isArray(input.members) ? input.members : []).map(cleanMember_);
  if (members.length > 100) throw new Error("Limite de membros atingido.");
  var ids = Object.create(null);
  members.forEach(function (member) {
    if (ids[member.id]) throw new Error("Membro duplicado.");
    ids[member.id] = true;
  });
  var availability = Object.create(null);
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
      if (period.votingClosed !== undefined && typeof period.votingClosed !== "boolean") throw new Error("Estado de votação inválido.");
      if (period.followMorningSetting !== undefined && typeof period.followMorningSetting !== "boolean") throw new Error("Configuração do período inválida.");
      periods[month] = { start: period.start, end: period.end, locked: period.locked === true,
        votingClosed: period.votingClosed === undefined ? period.locked === true : period.votingClosed,
        followMorningSetting: period.followMorningSetting === true };
    }
  });
  var availabilityBySession = Object.create(null);
  Object.keys(objectMap_(input.availabilityBySession, "Disponibilidade por turno")).forEach(function (id) {
    if (!ids[id]) return;
    var votes = objectMap_(input.availabilityBySession[id], "Disponibilidade por turno");
    availabilityBySession[id] = {};
    ["morning", "evening"].forEach(function (session) {
      var dates = votes[session] === undefined ? [] : votes[session];
      if (!Array.isArray(dates) || dates.length > 400 || dates.some(function (date) { return !validDate_(date); })) throw new Error("Disponibilidade por turno inválida.");
      availabilityBySession[id][session] = cleanDates_(dates);
    });
  });
  var occupations = {};
  Object.keys(objectMap_(input.occupations, "Ocupações")).forEach(function (date) {
    if (!validDate_(date)) throw new Error("Data de ocupação inválida.");
    var day = objectMap_(input.occupations[date], "Ocupações");
    occupations[date] = {};
    ["morning", "evening"].forEach(function (session) {
      var entries = day[session] === undefined ? [] : day[session];
      if (!Array.isArray(entries) || entries.length > 100) throw new Error("Lista de ocupações inválida.");
      var seen = Object.create(null);
      occupations[date][session] = [];
      entries.forEach(function (entry) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry) || typeof entry.memberId !== "string") throw new Error("Ocupação inválida.");
        if (!ids[entry.memberId]) return;
        var instrument = entry.instrument === undefined ? "" : entry.instrument;
        var vocal = entry.vocal === undefined ? "" : entry.vocal;
        if (typeof instrument !== "string" || typeof vocal !== "string" ||
            (instrument && INSTRUMENTS.indexOf(instrument) < 0) || (vocal && VOCALS.indexOf(vocal) < 0) ||
            (!instrument && !vocal) || seen[entry.memberId]) throw new Error("Ocupação inválida ou duplicada.");
        seen[entry.memberId] = true;
        occupations[date][session].push({ memberId: entry.memberId, instrument: instrument, vocal: vocal });
      });
    });
  });
  var sharedSongs = {};
  Object.keys(objectMap_(input.sharedSongs, "Músicas compartilhadas")).forEach(function (date) {
    if (!validDate_(date)) throw new Error("Data de músicas compartilhadas inválida.");
    var day = objectMap_(input.sharedSongs[date], "Músicas compartilhadas");
    sharedSongs[date] = {};
    ["morning", "evening"].forEach(function (session) {
      var entries = day[session] === undefined ? [] : day[session];
      if (!Array.isArray(entries) || entries.length > 200) throw new Error("Lista de músicas compartilhadas inválida.");
      var seen = Object.create(null);
      sharedSongs[date][session] = entries.map(function (id) {
        if (!songId_(id) || seen[id]) throw new Error("Música compartilhada inválida ou duplicada.");
        seen[id] = true;
        return id;
      });
    });
  });
  var sharedSongTransposes = {};
  Object.keys(objectMap_(input.sharedSongTransposes, "Tons das músicas")).forEach(function (date) {
    if (!validDate_(date)) throw new Error("Data de tons inválida.");
    var day = objectMap_(input.sharedSongTransposes[date], "Tons das músicas");
    var cleanDay = { morning: Object.create(null), evening: Object.create(null) };
    ["morning", "evening"].forEach(function (session) {
      var values = objectMap_(day[session], "Tons das músicas");
      Object.keys(values).forEach(function (id) {
        var steps = values[id];
        if (!songId_(id) || !Number.isSafeInteger(steps) || steps < 0 || steps > 11) throw new Error("Tom de música inválido.");
        if (sharedSongs[date] && sharedSongs[date][session].indexOf(id) >= 0) cleanDay[session][id] = steps;
      });
    });
    if (sharedSongs[date]) sharedSongTransposes[date] = cleanDay;
  });
  var songLinks = Object.create(null);
  Object.keys(objectMap_(input.songLinks, "Links de músicas")).forEach(function (id) {
    var links = input.songLinks[id];
    if (!songId_(id) || !links || typeof links !== "object" || Array.isArray(links)) throw new Error("Links de música inválidos.");
    var clean = {};
    ["youtube", "slides"].forEach(function (key) {
      var url = links[key] === undefined ? "" : links[key];
      var match = typeof url === "string" && url.match(/^https:\/\/([^/?#\s\\:@]+)(?::(\d{1,5}))?(?:[/?#][^\s\\]*)?$/i);
      if (typeof url !== "string" || url.length > 2000 ||
          (url && (!match || match[1].split(".").some(function (label) { return !label || /^-|-$/.test(label) || !/^[a-z0-9\u00a1-\uffff-]+$/i.test(label); }) ||
            (match[2] && Number(match[2]) > 65535) || /[\u0000-\u001f\u007f]/.test(url)))) throw new Error("Link de música inválido.");
      clean[key] = url;
    });
    songLinks[id] = clean;
  });
  var repertoires = {};
  var specialDates = cleanDates_(input.dates);
  var rehearsalTimes = {};
  Object.keys(objectMap_(input.rehearsalTimes, "Horários de ensaio")).forEach(function (date) {
    if (specialDates.indexOf(date) < 0) throw new Error("Horário de ensaio de data não cadastrada.");
    var times = objectMap_(input.rehearsalTimes[date], "Horários de ensaio");
    var clean = {};
    ["morning", "evening"].forEach(function (session) {
      var value = times[session] === undefined ? "" : times[session];
      if (typeof value !== "string" || (value && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))) throw new Error("Horário de ensaio inválido.");
      clean[session] = value;
    });
    if (!clean.morning && !clean.evening) throw new Error("Informe o horário de pelo menos um turno da data especial.");
    rehearsalTimes[date] = clean;
  });
  var dateDescriptions = {};
  if (input.dateDescriptions !== undefined && (!input.dateDescriptions || typeof input.dateDescriptions !== "object" || Array.isArray(input.dateDescriptions))) throw new Error("Descrições de datas inválidas.");
  Object.keys(input.dateDescriptions || {}).forEach(function (date) {
    var description = input.dateDescriptions[date];
    if (specialDates.indexOf(date) < 0 || typeof description !== "string" || description.length > 250) throw new Error("Descrição de data inválida.");
    if (description.trim()) dateDescriptions[date] = description.trim();
  });
  var programDetails = {};
  if (input.programDetails !== undefined && (!input.programDetails || typeof input.programDetails !== "object" || Array.isArray(input.programDetails))) throw new Error("Programação inválida.");
  Object.keys(input.programDetails || {}).forEach(function (date) {
    if (validDate_(date) !== true) throw new Error("Data da programação inválida.");
    var day = objectMap_(input.programDetails[date], "Programação");
    var cleanDay = {};
    ["morning", "evening"].forEach(function (session) {
      var values = day[session] || {};
      if (!values || typeof values !== "object" || Array.isArray(values)) throw new Error("Programação do turno inválida.");
      var prelude = typeof values.prelude === "string" ? values.prelude.trim() : "";
      var postlude = typeof values.postlude === "string" ? values.postlude.trim() : "";
      if (prelude.length > 250 || postlude.length > 250) throw new Error("Pré-lúdio ou pós-lúdio excede 250 caracteres.");
      cleanDay[session] = { prelude: prelude, postlude: postlude };
    });
    programDetails[date] = cleanDay;
  });
  if (input.repertoires !== undefined && (!input.repertoires || typeof input.repertoires !== "object" || Array.isArray(input.repertoires))) throw new Error("Repertórios inválidos.");
  Object.keys(input.repertoires || {}).forEach(function (date) {
    var repertoire = input.repertoires[date];
    if (!validDate_(date) || !repertoire || typeof repertoire !== "object") throw new Error("Data de repertório inválida.");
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
  return { version: Number.isSafeInteger(input.version) && input.version >= 0 ? input.version : 0, personalScheduleSync: true,
    morningPolicy: true, morningEnabled: input.morningEnabled === true,
    members: members, dates: specialDates, availability: availability, availabilityBySession: availabilityBySession,
    assignments: assignments, occupations: occupations, sharedSongs: sharedSongs, sharedSongTransposes: sharedSongTransposes, songLinks: songLinks,
    periods: periods, repertoires: repertoires, dateDescriptions: dateDescriptions, rehearsalTimes: rehearsalTimes,
    programDetails: programDetails };
}
function personalName_(name) {
  if (typeof name !== "string") throw new Error("Nome de acesso inválido.");
  var value = name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
  if (!value || value.length > 80 || /[\u0000-\u001f\u007f]/.test(value)) throw new Error("Nome de acesso inválido.");
  return value;
}
function validRegistrationName_(name) {
  if (typeof name !== "string") return false;
  var value = name.normalize("NFC").trim().replace(/\s+/g, " ");
  return value.length <= 80 && /^[\p{L}\p{M}]+(?:[ '-][\p{L}\p{M}]+)*\.[\p{L}\p{M}]+(?:[ '-][\p{L}\p{M}]+)*$/u.test(value);
}
function readPersonalAccounts_() {
  var sheet = usersSheet_();
  var properties = PropertiesService.getScriptProperties();
  if (sheet.getLastRow() < 2 && properties.getProperty("PERSONAL_ACCOUNTS_MIGRATED") !== "true") {
    var legacy = findFile_(PERSONAL_FILE_NAME).file;
    if (legacy) {
      var oldAccounts = JSON.parse(legacy.getBlob().getDataAsString("UTF-8"));
      if (!Array.isArray(oldAccounts)) throw new Error("Arquivo de repertórios pessoais inválido.");
      if (oldAccounts.length) writePersonalAccounts_(oldAccounts, sheet);
    }
    properties.setProperty("PERSONAL_ACCOUNTS_MIGRATED", "true");
  }
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    if (uniqueLeaderEnabled_()) {
      var bootstrapName = properties.getProperty("LEADER_NAME");
      if (bootstrapName && personalName_(bootstrapName) === personalName_("Gabriel.Rosa")) {
        var bootstrapId = properties.getProperty("LEADER_ID") || "ui-admin";
        var bootstrap = {
          name: personalName_("Gabriel.Rosa"),
          version: 1,
          repertoires: {},
          votingPromptMonths: [],
          profile: {
            id: bootstrapId,
            name: "Gabriel.Rosa",
            role: "admin",
            instruments: ["Guitarra", "Violão"],
            vocals: ["Melodia"]
          },
          active: true,
          email: ""
        };
        properties.setProperty("LEADER_ID", bootstrapId);
        writePersonalAccounts_([bootstrap], sheet);
        return [bootstrap];
      }
      throw new Error("LEADER_NAME deve indicar um cadastro de líder ativo existente.");
    }
    return [];
  }
  var accounts = sheet.getRange(2, 1, lastRow - 1, USERS_SHEET_HEADERS.length).getValues()
    .filter(function (row) { return row[0] !== ""; })
    .map(function (row) {
      var account = {
        name: personalName_(String(row[0])),
        version: Number(row[2]),
        repertoires: JSON.parse(String(row[7] || "{}")),
        votingPromptMonths: JSON.parse(String(row[9] || "[]")),
        email: String(row[10] || "").trim().toLowerCase(),
        profile: row[6] ? {
          id: String(row[6]), name: String(row[1]), role: String(row[3]),
          instruments: JSON.parse(String(row[4] || "[]")),
          vocals: JSON.parse(String(row[5] || "[]")),
          email: String(row[10] || "").trim().toLowerCase(),
          photo: row[11] === "REMOVIDA" ? "" : String(row[11] || ""),
          photoRemoved: row[11] === "REMOVIDA"
        } : null,
        active: row[8] !== false
      };
      if (!Number.isSafeInteger(account.version) || account.version < 0 ||
          !account.repertoires || typeof account.repertoires !== "object" || Array.isArray(account.repertoires) ||
          !validVotingPromptMonths_(account.votingPromptMonths)) {
        throw new Error("Cadastro inválido na planilha de usuários.");
      }
      return account;
    });
  if (uniqueLeaderEnabled_()) {
    var leaderId = properties.getProperty("LEADER_ID");
    if (!leaderId) {
      var leaderKey = personalName_(properties.getProperty("LEADER_NAME"));
      var selected = accounts.find(function (account) { return account.name === leaderKey && account.profile && account.profile.role === "admin" && account.active; });
      if (!selected) throw new Error("LEADER_NAME deve indicar um cadastro de líder ativo existente.");
      leaderId = selected.profile.id;
      properties.setProperty("LEADER_ID", leaderId);
    }
    var leaders = accounts.filter(function (account) { return account.profile && account.profile.id === leaderId; });
    if (leaders.length !== 1 || !leaders[0].active) {
      throw new Error("O cadastro do líder configurado não foi encontrado ou está inativo.");
    }
    if (properties.getProperty("MULTIPLE_LEADERS_MIGRATED") !== "true") {
      accounts.forEach(function (account) {
        if (!account.profile) return;
        if (account.profile.id === leaderId) account.profile.role = "admin";
        else if (account.profile.role === "admin") account.profile.role = "subleader";
      });
      writePersonalAccounts_(accounts, sheet);
      properties.setProperty("MULTIPLE_LEADERS_MIGRATED", "true");
    }
  }
  return accounts;
}
function readPersonalAccount_(name) {
  var key = personalName_(name);
  var account = readPersonalAccounts_().find(function (item) { return item.name === key; });
  if (!account) return { name: key, version: 0, repertoires: {}, profile: null, votingPromptMonths: [] };
  if (!Number.isSafeInteger(account.version) || account.version < 0) throw new Error("Versão do repertório inválida.");
  if (!account.repertoires || typeof account.repertoires !== "object" || Array.isArray(account.repertoires)) throw new Error("Repertório pessoal inválido.");
  return { name: key, version: account.version, repertoires: sanitize_({ repertoires: account.repertoires }).repertoires,
    profile: account.profile == null ? null : cleanPersonalProfile_(account.profile, key), active: account.active !== false,
    votingPromptMonths: account.votingPromptMonths };
}
function validVotingPromptMonths_(months) {
  return Array.isArray(months) && months.length <= 1000 && months.every(function (month) {
    return typeof month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  }) && new Set(months).size === months.length;
}
function cleanPersonalProfile_(profile, key) {
  var member = cleanMember_(profile);
  if (personalName_(member.name) !== key || ["admin", "subleader", "member"].indexOf(profile.role) < 0) throw new Error("Perfil pessoal inválido.");
  if (profile.role !== "member" && !member.instruments.length && !member.vocals.length) throw new Error("Perfil pessoal inválido.");
  var email = typeof profile.email === "string" ? profile.email.trim().toLowerCase() : "";
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("E-mail inválido.");
  var result = { id: member.id, name: member.name, role: profile.role, instruments: member.instruments, vocals: member.vocals };
  if (email) result.email = email;
  if (profile.photo !== undefined) {
    if (typeof profile.photo !== "string" || (profile.photo &&
        (profile.photo.length > 16000 || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(profile.photo)))) {
      throw new Error("Foto de perfil inválida ou muito grande.");
    }
    if (profile.photo) result.photo = profile.photo;
  }
  if (profile.photoRemoved === true && !result.photo) result.photoRemoved = true;
  return result;
}
function updatePersonalRepertoire_(body) {
  var key = personalName_(body.name);
  if (["personalProfile", "personalVotingPrompt"].indexOf(body.action) < 0 && (!validDate_(body.date) ||
      ["morning", "evening"].indexOf(body.session) < 0)) throw new Error("Data ou turno inválido.");
  if (["personalSet", "personalRemove", "personalImportShared"].indexOf(body.action) >= 0) {
    var personalSchedule = readSchedule_();
    if ((personalSchedule.periods[body.date.slice(0, 7)] || personalSchedule.dates.indexOf(body.date) >= 0 || fifthSunday_(body.date)) &&
        !sessionEnabled_(personalSchedule, body.date, body.session)) throw new Error("Este turno não está ativo nesta data.");
  }
  var accounts = readPersonalAccounts_();
  if (body.action === "personalProfile" && body.googleIdToken) {
    var googleProfile = verifyGoogleLogin_(body.googleIdToken);
    var invited = accounts.find(function (item) {
      var email = item.email || (item.profile && item.profile.email) || "";
      return email.toLowerCase() === googleProfile.email;
    });
    if (invited) {
      key = personalName_(body.name);
      var invitedIndex = accounts.indexOf(invited);
    }
  }
  var index = typeof invitedIndex === "number" ? invitedIndex : accounts.findIndex(function (item) { return item.name === key; });
  var account = index < 0 ? { name: key, version: 0, repertoires: {}, profile: null, active: true, votingPromptMonths: [] } : accounts[index];
  if (account.active === false) throw new Error("Cadastro desativado. Peça à liderança para reativá-lo.");
  if (!Number.isSafeInteger(account.version) || account.version < 0) throw new Error("Versão do repertório inválida.");
  if (!account.repertoires || typeof account.repertoires !== "object" || Array.isArray(account.repertoires)) throw new Error("Repertório pessoal inválido.");
  account = { name: key, version: account.version, repertoires: sanitize_({ repertoires: account.repertoires }).repertoires,
    profile: account.profile == null ? null : cleanPersonalProfile_(account.profile, key), active: account.active !== false,
    votingPromptMonths: account.votingPromptMonths };
  if (uniqueLeaderEnabled_() && account.profile && account.profile.role !== "member") requireManagerToken_(account, body.leaderToken);
  if (body.action === "personalVotingPrompt") {
    if (!account.profile || account.profile.id !== body.memberId) throw new Error("Cadastro não encontrado para o aviso de votação.");
    if (typeof body.month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(body.month)) throw new Error("Mês de votação inválido.");
    var votingPeriod = readSchedule_().periods[body.month];
    var today = Utilities.formatDate(new Date(), "America/Sao_Paulo", "yyyy-MM-dd");
    if (!votingPeriod || votingPeriod.locked || votingPeriod.votingClosed || today < votingPeriod.start || today > votingPeriod.end) {
      throw new Error("A votação deste mês não está aberta.");
    }
    if (account.votingPromptMonths.indexOf(body.month) < 0) account.votingPromptMonths.push(body.month);
    if (!validVotingPromptMonths_(account.votingPromptMonths)) throw new Error("Limite de avisos de votação atingido.");
  } else if (body.action === "personalProfile") {
    if (!validRegistrationName_(body.name) &&
        !(account.profile && personalName_(account.profile.name) === key &&
          personalName_(body.profile && body.profile.name) === key)) {
      throw new Error("Use o formato Nome.Sobrenome para cadastrar seu nome.");
    }
    if (body.createOnly && account.profile) return account;
    if (!body.createOnly && body.expectedVersion !== account.version) throw new Error("O perfil mudou em outro aparelho. Atualize e tente novamente.");
    var nextProfile = cleanPersonalProfile_(body.profile, key);
    if (body.profile.photo === undefined && account.profile) {
      if (account.profile.photo) nextProfile.photo = account.profile.photo;
      if (account.profile.photoRemoved) nextProfile.photoRemoved = true;
    } else if (body.profile.photo === "") nextProfile.photoRemoved = true;
    else delete nextProfile.photoRemoved;
    if (nextProfile.email) {
      var googleAccount = verifyGoogleLogin_(body.googleIdToken);
      if (googleAccount.email !== nextProfile.email) throw new Error("O e-mail informado não corresponde ao login do Google.");
      nextProfile.googleId = googleAccount.googleId;
    }
    if (account.profile && nextProfile.id !== account.profile.id) throw new Error("Não é permitido alterar o ID do cadastro.");
    if (account.profile && nextProfile.role !== account.profile.role || !account.profile && nextProfile.role !== "member") {
      requireAdminPassword_(body.password);
      if (account.profile && account.profile.id === PropertiesService.getScriptProperties().getProperty("LEADER_ID") && nextProfile.role !== "admin") {
        throw new Error("Não é permitido alterar o líder configurado.");
      }
    }
    if (!account.profile && accounts.some(function (item) { return item.profile && item.profile.id === nextProfile.id; })) throw new Error("ID de perfil já cadastrado.");
    account.name = key;
    if (!account.email && body.googleIdToken) {
      var linkedGoogle = verifyGoogleLogin_(body.googleIdToken);
      account.email = linkedGoogle.email;
    }
    account.profile = nextProfile;
  } else {
    var day = account.repertoires[body.date] || { morning: [], evening: [] };
    var entries = day[body.session];
    if (body.action === "personalSet") {
      var entry = body.entry;
      if (!entry || typeof entry !== "object" || typeof entry.id !== "string") throw new Error("Música de repertório inválida.");
      var existing = entries.findIndex(function (item) { return item.id === entry.id; });
      if (existing < 0) entries.push(entry);
      else entries[existing] = entry;
    } else if (body.action === "personalRemove") {
      if (typeof body.id !== "string" || !entries.some(function (entry) { return entry.id === body.id; })) throw new Error("Música não encontrada no repertório.");
      day[body.session] = entries.filter(function (entry) { return entry.id !== body.id; });
    } else {
      var schedule = readSchedule_();
      var period = schedule.periods[body.date.slice(0, 7)];
      var shared = period && period.locked ? schedule.repertoires[body.date] : null;
      var previous = body.entries === undefined ? [] : body.entries;
      if (!Array.isArray(previous) || previous.length > 200) throw new Error("Lista de repertório anterior inválida.");
      var source = previous.concat(shared ? shared[body.session] : []);
      if (!source.length) throw new Error("Não há músicas anteriores para copiar neste turno.");
      source.forEach(function (entry) {
        if (!entry || typeof entry.id !== "string") throw new Error("Música de repertório inválida.");
        if (!entries.some(function (item) { return item.id === entry.id; })) entries.push(entry);
      });
    }
    account.repertoires[body.date] = day;
    account.repertoires = sanitize_({ repertoires: account.repertoires }).repertoires;
  }
  account.version++;
  if (index < 0) {
    if (accounts.length >= 1000) throw new Error("Limite de repertórios pessoais atingido.");
    accounts.push(account);
  } else accounts[index] = account;
  writePersonalAccounts_(accounts);
  return account;
}
function usersSheet_() {
  var id = PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");
  if (!id) throw new Error("Configure SPREADSHEET_ID nas propriedades do script.");
  var spreadsheet = SpreadsheetApp.openById(id);
  var sheet = spreadsheet.getSheetByName(USERS_SHEET_NAME);
  if (!sheet) sheet = spreadsheet.insertSheet(USERS_SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, USERS_SHEET_HEADERS.length).setValues([USERS_SHEET_HEADERS]);
  } else {
    var headers = sheet.getRange(1, 1, 1, USERS_SHEET_HEADERS.length).getValues()[0];
    var isV1 = USERS_SHEET_HEADERS_V1.every(function (header, index) { return headers[index] === header; }) &&
      !headers[8] && !headers[9];
    if (isV1) {
      sheet.getRange(1, 9, 1, 3).setValues([["Ativo", "Avisos de votação (JSON)", "E-mail Google"]]);
      if (sheet.getLastRow() > 1) {
        sheet.getRange(2, 9, sheet.getLastRow() - 1, 1)
          .setValues(Array.from({ length: sheet.getLastRow() - 1 }, function () { return [true]; }));
      }
    } else if (USERS_SHEET_HEADERS_V2.every(function (header, index) { return headers[index] === header; }) && !headers[9]) {
      sheet.getRange(1, 10, 1, 1).setValues([["Avisos de votação (JSON)"]]);
    } else if (USERS_SHEET_HEADERS_V3.every(function (header, index) { return headers[index] === header; }) && !headers[10]) {
      sheet.getRange(1, 11, 1, 1).setValues([["E-mail Google"]]);
    } else if (USERS_SHEET_HEADERS.some(function (header, index) { return headers[index] !== header; })) {
      if (!USERS_SHEET_HEADERS_V4.every(function (header, index) { return headers[index] === header; }) || headers[11]) {
        throw new Error("A primeira linha da aba Usuarios precisa conter os cabeçalhos do Sound-Asaph.");
      }
    }
    if (!headers[11]) {
      if (sheet.getLastRow() > 1 && sheet.getRange(2, 12, sheet.getLastRow() - 1, 1).getValues()
          .some(function (row) { return row[0] !== "" && row[0] !== null; })) {
        throw new Error("A coluna 12 da aba Usuarios contém dados. Mova-os antes de adicionar fotos.");
      }
      sheet.getRange(1, 12, 1, 1).setValues([["Foto do perfil"]]);
    }
  }
  return sheet;
}
function writePersonalAccounts_(accounts, sheet) {
  sheet = sheet || usersSheet_();
  var rows = accounts.map(function (account) {
    var profile = account.profile;
    return [profile ? profile.name : account.name, profile ? profile.name : account.name, account.version,
      profile ? profile.role : "", JSON.stringify(profile ? profile.instruments : []),
      JSON.stringify(profile ? profile.vocals : []), profile ? profile.id : "",
      JSON.stringify(account.repertoires || {}), account.active !== false, JSON.stringify(account.votingPromptMonths || []),
      profile && profile.email ? profile.email : (account.email || ""),
      profile && profile.photo ? profile.photo : (profile && profile.photoRemoved ? "REMOVIDA" : "")];
  });
  var previousLastRow = sheet.getLastRow();
  if (rows.length) sheet.getRange(2, 1, rows.length, USERS_SHEET_HEADERS.length).setValues(rows);
  if (previousLastRow > rows.length + 1) {
    sheet.getRange(rows.length + 2, 1, previousLastRow - rows.length - 1, USERS_SHEET_HEADERS.length).clearContent();
  }
}
function listAdminUsers_() {
  return readPersonalAccounts_().filter(function (account) { return account.profile; })
    .map(function (account) {
      return { name: account.profile.name, version: account.version, profile: cleanPersonalProfile_(account.profile, account.name),
        active: account.active !== false };
    }).sort(function (a, b) { return a.name.localeCompare(b.name, "pt-BR"); });
}
function renamePersonalAccount_(body) {
  var oldKey = personalName_(body.oldName);
  var newKey = personalName_(body.name);
  if (oldKey === newKey || !validRegistrationName_(body.name)) throw new Error("Informe um novo nome no formato Nome.Sobrenome.");
  var accounts = readPersonalAccounts_();
  var index = accounts.findIndex(function (account) { return account.name === oldKey; });
  if (index < 0 || !accounts[index].profile) throw new Error("Perfil atual não encontrado.");
  var account = accounts[index];
  if (uniqueLeaderEnabled_() && account.profile.role !== "member") requireManagerToken_(account, body.leaderToken);
  if (body.expectedVersion !== account.version) throw new Error("O perfil mudou em outro aparelho. Atualize e tente novamente.");
  if (accounts.some(function (item) { return item.name === newKey; })) throw new Error("Já existe um cadastro ou repertório com esse nome.");
  var currentProfile = cleanPersonalProfile_(account.profile, oldKey);
  if (!body.profile || body.profile.role !== currentProfile.role) throw new Error("Somente a administração pode alterar o papel do cadastro.");
  var profile = cleanPersonalProfile_({
    id: currentProfile.id,
    name: body.name,
    role: body.profile && body.profile.role,
    instruments: body.profile && body.profile.instruments,
    vocals: body.profile && body.profile.vocals,
    email: body.profile && body.profile.email,
    photo: body.profile && body.profile.photo !== undefined ? body.profile.photo : currentProfile.photo,
    photoRemoved: body.profile && body.profile.photo === "" ? true :
      (body.profile && body.profile.photo ? false : currentProfile.photoRemoved)
  }, newKey);
  var schedule = readSchedule_();
  var memberIndex = schedule.members.findIndex(function (member) { return member.id === profile.id; });
  if (memberIndex >= 0) {
    schedule.members[memberIndex] = cleanMember_({
      id: profile.id, name: profile.name, instruments: profile.instruments, vocals: profile.vocals
    });
    schedule.version++;
    writeSchedule_(schedule);
  }
  account.name = newKey;
  account.profile = profile;
  account.version++;
  accounts[index] = account;
  writePersonalAccounts_(accounts);
  return account;
}
function manageAdminUser_(body) {
  var accounts = readPersonalAccounts_();
  var key = personalName_(body.name);
  var index = accounts.findIndex(function (account) { return account.name === key; });
  if (index < 0 || !accounts[index].profile) throw new Error("Cadastro não encontrado.");
  var account = accounts[index];
  account.profile = cleanPersonalProfile_(account.profile, key);
  if (uniqueLeaderEnabled_()) {
    var manager = requireManager_(body);
    if (account.profile.role === "admin") requireLeader_(manager, body.leaderToken);
    var configuredLeader = account.profile.id === PropertiesService.getScriptProperties().getProperty("LEADER_ID");
    if (body.action === "adminSetUserActive" && configuredLeader && body.active === false) {
      throw new Error("O líder configurado não pode ser desativado.");
    }
    if (body.action === "adminUpdateUser" && body.profile) {
      if (configuredLeader && body.profile.role !== "admin") throw new Error("Não é permitido alterar o líder configurado.");
      if (body.profile.role !== account.profile.role) requireLeader_(manager, body.leaderToken);
    }
  }
  if (body.expectedVersion !== account.version) throw new Error("O cadastro mudou em outro aparelho. Atualize e tente novamente.");
  var schedule = readSchedule_();
  if (body.action === "adminUpdateUser") {
    if (!body.profile || !validRegistrationName_(body.profile.name)) throw new Error("Use o formato Nome.Sobrenome para cadastrar o nome.");
    var newKey = personalName_(body.profile.name);
    if (accounts.some(function (item, itemIndex) { return itemIndex !== index && item.name === newKey; })) {
      throw new Error("Já existe um cadastro com esse nome.");
    }
    var profile = cleanPersonalProfile_({
      id: account.profile.id,
      name: body.profile.name,
      role: body.profile.role,
      instruments: body.profile.instruments,
      vocals: body.profile.vocals,
      email: body.profile.email,
      photo: account.profile.photo, photoRemoved: account.profile.photoRemoved
    }, newKey);
    var memberIndex = schedule.members.findIndex(function (member) { return member.id === profile.id; });
    if (memberIndex >= 0) {
      schedule.members[memberIndex] = cleanMember_({
        id: profile.id, name: profile.name, instruments: profile.instruments, vocals: profile.vocals
      });
      schedule.version++;
      writeSchedule_(schedule);
    }
    account.name = newKey;
    account.profile = profile;
  } else if (body.action === "adminSetUserActive") {
    if (typeof body.active !== "boolean") throw new Error("Estado do cadastro inválido.");
    if (!body.active) {
      var wasMember = schedule.members.some(function (member) { return member.id === account.profile.id; });
      schedule.members = schedule.members.filter(function (member) { return member.id !== account.profile.id; });
      delete schedule.availability[account.profile.id];
      Object.keys(schedule.assignments).forEach(function (date) {
        schedule.assignments[date] = schedule.assignments[date].filter(function (id) { return id !== account.profile.id; });
      });
      if (wasMember) {
        schedule.version++;
        writeSchedule_(sanitize_(schedule));
      }
    }
    account.active = body.active;
  } else {
    throw new Error("Ação administrativa inválida.");
  }
  account.version++;
  accounts[index] = account;
  writePersonalAccounts_(accounts);
  return { user: { name: account.profile.name, version: account.version, profile: account.profile, active: account.active !== false } };
}
function sendTeamInvites_(body) {
  var emails = typeof body.emails === "string" ? body.emails : "";
  var found = emails.match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
  var recipients = Array.from(new Set(found.map(function (email) { return email.trim().toLowerCase(); })));
  if (!recipients.length) throw new Error("Nenhum e-mail válido foi informado.");
  if (recipients.length > 50) throw new Error("Envie no máximo 50 convites por vez.");

  var appUrl = PropertiesService.getScriptProperties().getProperty("APP_URL") ||
    "https://gabrielrosa-dev.github.io/Sound-Asaph/";
  var subject = "Convite para o Sound-Asaph";
  var text = "Você foi convidado para acessar o aplicativo Sound-Asaph.\n\nAbra o aplicativo e entre com sua conta Google:\n" + appUrl +
    "\n\nApós entrar, complete seu perfil com nome, instrumentos e funções.";
  var html = "<div style=\"font-family:Arial,sans-serif;color:#222238\"><h2>Convite para o Sound-Asaph</h2>" +
    "<p>Você foi convidado para acessar o aplicativo da equipe de louvor.</p>" +
    "<p><a href=\"" + appUrl + "\" style=\"display:inline-block;padding:12px 18px;background:#6752c9;color:#fff;text-decoration:none;border-radius:8px\">Abrir Sound-Asaph</a></p>" +
    "<p>Entre com sua conta Google e complete seu cadastro.</p></div>";

  recipients.forEach(function (email) {
    GmailApp.sendEmail(email, subject, text, { htmlBody: html, name: "Sound-Asaph" });
  });
  return { sentCount: recipients.length, emails: recipients };
}

function createAdminUser_(body) {
  if (!uniqueLeaderEnabled_()) throw new Error("Configure LEADER_NAME nas propriedades do script.");
  if (!body.profile || !validRegistrationName_(body.profile.name)) throw new Error("Use o formato Nome.Sobrenome para cadastrar o nome.");
  if (!body.profile.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.profile.email)) throw new Error("Informe um e-mail válido para o cadastro.");
  var accounts = readPersonalAccounts_();
  var key = personalName_(body.profile.name);
  if (accounts.some(function (account) { return account.name === key; })) throw new Error("Já existe um cadastro ou repertório com esse nome.");
  if (accounts.length >= 1000) throw new Error("Limite de repertórios pessoais atingido.");
  var requestedRole = ["member", "subleader", "admin"].indexOf(body.profile.role) >= 0 ? body.profile.role : "member";
  if (requestedRole === "admin") requireLeader_(requireManager_(body), body.leaderToken);
  if (requestedRole === "subleader") requireManager_(body);
  var profile = cleanPersonalProfile_({ id: Utilities.getUuid(), name: body.profile.name, role: requestedRole,
    instruments: body.profile.instruments, vocals: body.profile.vocals, email: body.profile.email }, key);
  var account = { name: key, version: 1, profile: profile, active: true, repertoires: {} };
  accounts.push(account);
  writePersonalAccounts_(accounts);
  return { user: { name: profile.name, version: account.version, profile: profile, active: true } };
}
function resetAccountsAndImportEmails_(body) {
  var properties = PropertiesService.getScriptProperties();
  var leaderId = properties.getProperty("LEADER_ID");
  var leaderName = properties.getProperty("LEADER_NAME");
  if (!leaderId && !leaderName) throw new Error("Configure LEADER_ID ou LEADER_NAME antes do reset.");
  var accounts = readPersonalAccounts_();
  var leaderKey = leaderName ? personalName_(leaderName) : "";
  var leader = accounts.find(function (account) {
    return (leaderId && account.profile && account.profile.id === leaderId) ||
      (leaderKey && account.name === leaderKey);
  });
  if (!leader || !leader.profile) throw new Error("O cadastro do líder configurado não foi encontrado.");

  var emails = typeof body.emails === "string" ? body.emails : "";
  var found = emails.match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
  var uniqueEmails = Array.from(new Set(found.map(function (email) { return email.trim().toLowerCase(); })));

  leader.profile = cleanPersonalProfile_({
    id: leader.profile.id,
    name: leader.profile.name,
    role: "admin",
    instruments: leader.profile.instruments,
    vocals: leader.profile.vocals,
    email: leader.profile.email,
    photo: leader.profile.photo, photoRemoved: leader.profile.photoRemoved
  }, leader.name);
  leader.repertoires = {};
  leader.votingPromptMonths = [];
  leader.active = true;
  leader.version = Math.max(1, Number(leader.version) + 1);

  var usedNames = [leader.name];
  var pending = uniqueEmails.map(function (email, index) {
    var local = email.split("@")[0].replace(/[._-]+/g, ".");
    local = local.replace(/[^\p{L}\p{M}. '-]/gu, "").replace(/^\.+|\.+$/g, "");
    if (!local) local = "Convidado";
    var name = local.split(".").map(function (part) {
      part = part.trim();
      return part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : "";
    }).filter(Boolean).join(".") + ".Pendente";
    while (usedNames.indexOf(name) >= 0) name = name + "." + (index + 1);
    usedNames.push(name);
    var key = personalName_(name);
    return { name: key, version: 1, repertoires: {}, profile: null, active: true,
      votingPromptMonths: [], email: email };
  });

  writePersonalAccounts_([leader].concat(pending));

  var schedule = readSchedule_();
  var leaderMember = cleanMember_({
    id: leader.profile.id,
    name: leader.profile.name,
    instruments: leader.profile.instruments,
    vocals: leader.profile.vocals
  });
  schedule.members = [leaderMember];
  schedule.availability = {};
  schedule.availabilityBySession = {};
  schedule.assignments = {};
  schedule.occupations = {};
  schedule.sharedSongs = {};
  schedule.sharedSongTransposes = {};
  schedule.repertoires = {};
  schedule.songLinks = {};
  schedule.version++;
  writeSchedule_(schedule);
  return { leader: leader.profile, pendingCount: pending.length, emails: uniqueEmails };
}
function pendingNames_(pending) {
  return Array.isArray(pending) ? pending.map(function (account) { return account.name; }) : [];
}
function authorizeDataAccess() {
  usersSheet_();
  findFile_();
  return "Acesso ao Drive e à planilha autorizado.";
}

function authorizeEmailSending() {
  GmailApp.getInboxUnreadCount();
  return "Acesso ao Gmail autorizado.";
}
function findFile_(name) {
  var id = PropertiesService.getScriptProperties().getProperty("FOLDER_ID");
  if (!id) throw new Error("Configure FOLDER_ID nas propriedades do script.");
  var folder = DriveApp.getFolderById(id);
  var files = folder.getFilesByName(name || FILE_NAME);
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
