'use strict';
// Warianty imion i nazwisk spotykane w metrykach (polski, łacina, niemiecki, rosyjski)
// – bez internetu i bez AI. Claude może dodać kolejne (zadanie „warianty” w ai-tasks.js).
(function (root, factory) {
  const mod = factory(root.Rodowod ? root.Rodowod.text : require('./text'));
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.Rodowod = root.Rodowod || {}).variants = mod;
})(typeof self !== 'undefined' ? self : this, function (T) {
  // polski | łacina | niemiecki | rosyjski (cyrylica) | rosyjski (transliteracja) | zdrobnienia/inne
  const GIVEN = [
    // mężczyźni
    'Adam|Adamus|Adam|Адам|Adam|',
    'Andrzej|Andreas|Andreas|Андрей|Andriej|Jędrzej',
    'Antoni|Antonius|Anton|Антон|Anton|Antoś',
    'Bartłomiej|Bartholomaeus|Bartholomäus|Варфоломей|Warfołomiej|Bartosz',
    'Błażej|Blasius|Blasius|Власий|Własij|',
    'Franciszek|Franciscus|Franz|Франциск|Francisk|Franek',
    'Grzegorz|Gregorius|Gregor|Григорий|Grigorij|',
    'Ignacy|Ignatius|Ignaz|Игнатий|Ignatij|',
    'Jakub|Jacobus|Jakob|Якуб|Jakub|Jakób',
    'Jan|Joannes|Johann|Иван|Iwan|Johannes;Jaś',
    'Józef|Josephus|Joseph|Иосиф|Iosif|Josef',
    'Kazimierz|Casimirus|Kasimir|Казимир|Kazimir|',
    'Karol|Carolus|Karl|Карл|Karl|',
    'Krzysztof|Christophorus|Christoph|Христофор|Christofor|',
    'Ludwik|Ludovicus|Ludwig|Людвиг|Ludwig|',
    'Łukasz|Lucas|Lukas|Лука|Luka|',
    'Maciej|Matthias|Matthias|Матвей|Matwiej|Mateusz',
    'Marcin|Martinus|Martin|Мартин|Martin|',
    'Michał|Michael|Michael|Михаил|Michaił|',
    'Mikołaj|Nicolaus|Nikolaus|Николай|Nikołaj|',
    'Paweł|Paulus|Paul|Павел|Pawieł|',
    'Piotr|Petrus|Peter|Пётр|Piotr|',
    'Szymon|Simon|Simon|Семён|Siemion|',
    'Stanisław|Stanislaus|Stanislaus|Станислав|Stanisław|Stach',
    'Stefan|Stephanus|Stephan|Стефан|Stiefan|Szczepan',
    'Tomasz|Thomas|Thomas|Фома|Foma|',
    'Walenty|Valentinus|Valentin|Валентин|Walentin|',
    'Wawrzyniec|Laurentius|Lorenz|Лаврентий|Ławrientij|',
    'Wincenty|Vincentius|Vinzenz|Викентий|Wikientij|',
    'Wojciech|Adalbertus|Adalbert|Войцех|Wojciech|Albert',
    'Feliks|Felix|Felix|Феликс|Feliks|',
    'Florian|Florianus|Florian|Флориан|Florian|',
    'Leon|Leo|Leo|Лев|Lew|',
    'Augustyn|Augustinus|Augustin|Августин|Awgustin|',
    'Aleksander|Alexander|Alexander|Александр|Aleksandr|',
    'Teodor|Theodorus|Theodor|Фёдор|Fiodor|',
    'Wiktor|Victor|Viktor|Виктор|Wiktor|',
    'Władysław|Ladislaus|Ladislaus|Владислав|Władisław|',
    'Bogumił|Theophilus|Gottlieb|Богумил|Bogumił|',
    'Kacper|Casparus|Kaspar|Каспер|Kasper|',
    'Mateusz|Matthaeus|Matthäus|Матфей|Matfiej|',
    'Jerzy|Georgius|Georg|Георгий|Gieorgij|Jury',
    'Sebastian|Sebastianus|Sebastian|Себастьян|Siebastian|',
    'Tadeusz|Thaddaeus|Thaddäus|Фаддей|Faddiej|',
    'Benedykt|Benedictus|Benedikt|Бенедикт|Bienedikt|',
    'Dominik|Dominicus|Dominik|Доминик|Dominik|',
    'Hieronim|Hieronymus|Hieronymus|Иероним|Ijeronim|',
    // kobiety
    'Anna|Anna|Anna|Анна|Anna|Hanna',
    'Agnieszka|Agnes|Agnes|Агнешка|Agnieszka|Agata',
    'Barbara|Barbara|Barbara|Варвара|Warwara|',
    'Elżbieta|Elisabetha|Elisabeth|Елизавета|Jelizawieta|Elisabeth',
    'Ewa|Eva|Eva|Ева|Jewa|',
    'Franciszka|Francisca|Franziska|Франциска|Franciska|',
    'Helena|Helena|Helene|Елена|Jelena|',
    'Jadwiga|Hedvigis|Hedwig|Ядвига|Jadwiga|',
    'Józefa|Josepha|Josepha|Юзефа|Juzefa|Józefata',
    'Julianna|Juliana|Juliane|Юлиана|Juliana|Julia',
    'Katarzyna|Catharina|Katharina|Екатерина|Jekaterina|Kasia',
    'Małgorzata|Margaretha|Margarethe|Маргарита|Margarita|',
    'Marianna|Marianna|Marianne|Марианна|Marianna|Maria',
    'Maria|Maria|Maria|Мария|Marija|Marianna',
    'Magdalena|Magdalena|Magdalena|Магдалина|Magdalina|',
    'Rozalia|Rosalia|Rosalie|Розалия|Rozalija|',
    'Weronika|Veronica|Veronika|Вероника|Wieronika|',
    'Zofia|Sophia|Sophie|София|Sofija|',
    'Apolonia|Apollonia|Apollonia|Аполлония|Apołłonija|',
    'Teresa|Theresia|Theresia|Тереза|Tieriesa|',
    'Antonina|Antonina|Antonie|Антонина|Antonina|',
    'Dorota|Dorothea|Dorothea|Доротея|Dorotieja|',
    'Konstancja|Constantia|Konstanze|Констанция|Konstancija|',
    'Łucja|Lucia|Lucie|Люция|Ljucija|',
    'Regina|Regina|Regina|Регина|Riegina|',
    'Salomea|Salomea|Salome|Саломея|Sałomieja|',
    'Tekla|Thecla|Thekla|Фёкла|Fiokła|',
    'Wiktoria|Victoria|Viktoria|Виктория|Wiktorija|',
    'Ludwika|Ludovica|Luise|Людвика|Ludwika|',
    'Petronela|Petronella|Petronella|Петронелла|Pietroniella|',
    'Kunegunda|Cunegundis|Kunigunde|Кунегунда|Kuniegunda|'
  ].map((line) => {
    const [pl, la, de, ru, ruLat, more] = line.split('|');
    return { pl, la, de, ru, ruLat, other: (more || '').split(';').filter(Boolean) };
  });

  const LANG = { pl: 'polski', la: 'łacina', de: 'niemiecki', ru: 'rosyjski', ruLat: 'rosyjski (transliteracja)', other: 'inna forma' };

  function givenVariants(name) {
    const f = T.fold(name).trim();
    if (!f) return [];
    const out = [];
    const seen = new Set([f]);
    for (const g of GIVEN) {
      const all = [g.pl, g.la, g.de, g.ru, g.ruLat, ...g.other];
      if (!all.some((x) => T.fold(x) === f)) continue;
      for (const k of ['pl', 'la', 'de', 'ruLat', 'ru']) {
        const v = g[k];
        if (v && !seen.has(T.fold(v))) { seen.add(T.fold(v)); out.push({ value: v, note: LANG[k] }); }
      }
      for (const v of g.other) if (!seen.has(T.fold(v))) { seen.add(T.fold(v)); out.push({ value: v, note: LANG.other }); }
    }
    return out;
  }

  // Formy męskie/żeńskie i dawne zapisy nazwiska.
  function surnameVariants(surname) {
    const s = String(surname || '').trim();
    if (!s) return [];
    const out = [];
    const seen = new Set([T.fold(s)]);
    const add = (value, note) => {
      if (!value) return;
      const k = T.fold(value);
      if (seen.has(k) || value.length < 2) return;
      seen.add(k);
      out.push({ value, note });
    };
    const low = s.toLowerCase();
    const pairs = [['ski', 'ska'], ['cki', 'cka'], ['dzki', 'dzka'], ['sky', 'ska'], ['ny', 'na'], ['y', 'a'], ['i', 'a']];
    for (const [m, f] of pairs) {
      if (low.endsWith(m) && s.length > m.length + 1) { add(s.slice(0, -m.length) + f, 'forma żeńska'); break; }
      if (low.endsWith(f) && s.length > f.length + 1 && m !== 'y' && m !== 'i') { add(s.slice(0, -f.length) + m, 'forma męska'); break; }
    }
    if (/[bcćdfghjklłmnńprsśtwzźż]$/i.test(s)) {
      add(s + 'owa', 'żona (dawna forma)');
      add(s + 'ówna', 'córka (dawna forma)');
    }
    if (/owa$/i.test(s)) add(s.slice(0, -3), 'nazwisko męża');
    if (/ówna$/i.test(s)) add(s.slice(0, -4), 'nazwisko ojca');
    // dawna i obca pisownia
    if (/ski$|cki$/i.test(s)) add(s.replace(/i$/, 'y'), 'pisownia dawna/niemiecka');
    if (/([aeiouy])j([aeiou])/i.test(s)) add(s.replace(/([aeiouy])j([aeiou])/i, '$1y$2'), 'dawna pisownia (j→y)');
    if (/w/i.test(s)) add(s.replace(/w/g, 'v').replace(/^W/, 'V'), 'pisownia niemiecka (w→v)');
    if (/sz/i.test(s)) add(s.replace(/sz/g, 'sch').replace(/^Sz/, 'Sch'), 'pisownia niemiecka (sz→sch)');
    if (/cz/i.test(s)) add(s.replace(/cz/g, 'tsch').replace(/^Cz/, 'Tsch'), 'pisownia niemiecka (cz→tsch)');
    if (/[łąęóśćńźż]/i.test(s)) add(T.cap(T.fold(s)), 'bez polskich znaków');
    if (/ó/i.test(s)) add(s.replace(/ó/g, 'u'), 'ó zapisane jako u');
    if (/rz/i.test(s)) add(s.replace(/rz/g, 'ż'), 'rz ↔ ż');
    if (/ż/i.test(s)) add(s.replace(/ż/g, 'rz'), 'ż ↔ rz');
    if (/ch/i.test(s)) add(s.replace(/ch/g, 'h'), 'ch ↔ h');
    else if (/h/i.test(s) && !/[cs]h/i.test(s)) add(s.replace(/h/g, 'ch'), 'h ↔ ch');
    return out.slice(0, 12);
  }

  // Jedna osoba z formularza → lista zapytań (tylko zaznaczone warianty).
  function expandQuery(q, chosen) {
    const surnames = [q.surname, ...((chosen && chosen.surnames) || [])].filter(Boolean);
    const givens = [q.given, ...((chosen && chosen.given) || [])];
    const list = [];
    const seen = new Set();
    for (const s of surnames) {
      for (const g of givens.length ? givens : ['']) {
        const key = T.fold(s) + '|' + T.fold(g || '');
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({ ...q, surname: s, given: g || '' });
      }
    }
    return list;
  }

  return { GIVEN, givenVariants, surnameVariants, expandQuery };
});
