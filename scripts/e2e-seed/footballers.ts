// S21: the footballers the dream team journey (.maestro/flows/dream-team.yaml)
// picks from, loaded by seed step 10 through public.import_footballers. Real
// Wikidata rows (CC0, scripts/import-footballers on 28 November 2026): the
// most famous of each position, enough to auto-fill 11-a-side and a bench,
// plus Víctor Valdés, whom the flow finds by typing "valdes". No photos.
export type E2eFootballer = {
  id: string;
  name: string;
  aliases: string[];
  nationalityId: string | null;
  nationalityName: string | null;
  position: 'GK' | 'DEF' | 'MID' | 'FWD';
  birthYear: number | null;
  activeFrom: number | null;
  activeTo: number | null;
  fame: number;
  shirtColours: string[];
};

export const E2E_FOOTBALLERS: readonly E2eFootballer[] = [
  {id: "Q68060", name: "Gianluigi Buffon", aliases: ["Gigi Buffon","Buffon","Τζιανλουίτζι Μπουφόν"], nationalityId: "Q38", nationalityName: "Italy", position: "GK", birthYear: 1978, activeFrom: 1993, activeTo: 2023, fame: 114, shirtColours: ["#00FF00","#FFFFFF","#FF0000"]},
  {id: "Q11584", name: "Iker Casillas", aliases: ["Iker Casillas Fernández","Ίκερ Κασίγιας"], nationalityId: "Q29", nationalityName: "Spain", position: "GK", birthYear: 1981, activeFrom: 1996, activeTo: 2020, fame: 101, shirtColours: ["#FF0000","#FFD700"]},
  {id: "Q107365", name: "Manuel Neuer", aliases: ["Manuel Peter Neuer","Μάνουελ Νόιερ"], nationalityId: "Q183", nationalityName: "Germany", position: "GK", birthYear: 1986, activeFrom: 2004, activeTo: 2026, fame: 99, shirtColours: ["#000000","#FF0000","#FFD700"]},
  {id: "Q167828", name: "Lev Yashin", aliases: ["Lev Ivanovich Yashin","Lev Yachine","Lew Jaschin","Λεβ Γιάσιν","Lev Jasjin"], nationalityId: "Q15180", nationalityName: "Soviet Union", position: "GK", birthYear: 1929, activeFrom: 1950, activeTo: 1970, fame: 88, shirtColours: ["#FF0000","#FFD700"]},
  {id: "Q47548", name: "Víctor Valdés", aliases: ["Βίκτορ Βαλντές"], nationalityId: "Q29", nationalityName: "Spain", position: "GK", birthYear: 1982, activeFrom: 2000, activeTo: 2017, fame: 74, shirtColours: ["#FF0000","#FFD700"]},
  {id: "Q4457", name: "Franz Beckenbauer", aliases: ["Der Kaiser","Φραντς Μπεκενμπάουερ"], nationalityId: "Q713750", nationalityName: "West Germany", position: "DEF", birthYear: 1945, activeFrom: 1964, activeTo: 1983, fame: 116, shirtColours: ["#000000","#FF0000","#FFD700"]},
  {id: "Q17507", name: "Gerard Piqué", aliases: ["Ζεράρ Πικέ"], nationalityId: "Q29", nationalityName: "Spain", position: "DEF", birthYear: 1987, activeFrom: 2002, activeTo: 2022, fame: 91, shirtColours: ["#FF0000","#FFD700"]},
  {id: "Q483309", name: "Sergio Ramos", aliases: ["Σέρχιο Ράμος"], nationalityId: "Q29", nationalityName: "Spain", position: "DEF", birthYear: 1986, activeFrom: 2002, activeTo: 2025, fame: 90, shirtColours: ["#FF0000","#FFD700"]},
  {id: "Q83106", name: "Jürgen Klopp", aliases: ["Jürgen Norbert Klopp","Juergen Klopp","Γιούργκεν Κλοπ"], nationalityId: "Q183", nationalityName: "Germany", position: "DEF", birthYear: 1967, activeFrom: 1987, activeTo: 2001, fame: 88, shirtColours: ["#000000","#FF0000","#FFD700"]},
  {id: "Q43682", name: "Philipp Lahm", aliases: ["Φίλιπ Λαμ"], nationalityId: "Q183", nationalityName: "Germany", position: "DEF", birthYear: 1983, activeFrom: 1999, activeTo: 2017, fame: 87, shirtColours: ["#000000","#FF0000","#FFD700"]},
  {id: "Q172720", name: "Daniel Alves", aliases: ["Daniel Alves da Silva","Dani Alves","Ντάνιελ Άλβες"], nationalityId: "Q155", nationalityName: "Brazil", position: "DEF", birthYear: 1983, activeFrom: 2001, activeTo: 2023, fame: 85, shirtColours: ["#00FF00","#FFFF00","#0000FF"]},
  {id: "Q102027", name: "Fabio Cannavaro", aliases: ["Il muro de Berlino","Φάμπιο Καναβάρο"], nationalityId: "Q38", nationalityName: "Italy", position: "DEF", birthYear: 1973, activeFrom: 1988, activeTo: 2011, fame: 84, shirtColours: ["#00FF00","#FFFFFF","#FF0000"]},
  {id: "Q429039", name: "Roberto Carlos", aliases: ["Roberto Carlos da Silva Rocha","Ρομπέρτο Κάρλος"], nationalityId: "Q155", nationalityName: "Brazil", position: "DEF", birthYear: 1973, activeFrom: 1991, activeTo: 2016, fame: 83, shirtColours: ["#00FF00","#FFFF00","#0000FF"]},
  {id: "Q483027", name: "Paolo Maldini", aliases: ["Paolo Cesare Maldini","Πάολο Μαλντίνι"], nationalityId: "Q38", nationalityName: "Italy", position: "DEF", birthYear: 1968, activeFrom: 1985, activeTo: 2009, fame: 82, shirtColours: ["#00FF00","#FFFFFF","#FF0000"]},
  {id: "Q38136", name: "Marcelo Vieira", aliases: ["Marcelo Vieira da Silva Júnior","Marcelo","Marcelo da Silva Júnior","Μαρσέλο"], nationalityId: "Q155", nationalityName: "Brazil", position: "DEF", birthYear: 1988, activeFrom: 2005, activeTo: 2025, fame: 80, shirtColours: ["#00FF00","#FFFF00","#0000FF"]},
  {id: "Q83456", name: "John Terry", aliases: ["John George Terry","Τζον Τέρι"], nationalityId: "Q21", nationalityName: "England", position: "DEF", birthYear: 1980, activeFrom: 1998, activeTo: 2018, fame: 80, shirtColours: ["#FFFFFF","#FF0000"]},
  {id: "Q151260", name: "Jérôme Boateng", aliases: ["Ζερόμ Μπόατενγκ"], nationalityId: "Q183", nationalityName: "Germany", position: "DEF", birthYear: 1988, activeFrom: 2004, activeTo: 2025, fame: 79, shirtColours: ["#000000","#FF0000","#FFD700"]},
  {id: "Q11571", name: "Cristiano Ronaldo", aliases: ["Cristiano Ronaldo dos Santos Aveiro","CR7","Κριστιάνο Ρονάλντο"], nationalityId: "Q45", nationalityName: "Portugal", position: "MID", birthYear: 1985, activeFrom: 1995, activeTo: 2026, fame: 215, shirtColours: ["#00FF00","#FF0000","#FFFF00"]},
  {id: "Q17515", name: "Diego Maradona", aliases: ["Diego Armando Maradona","Ντιέγκο Μαραντόνα"], nationalityId: "Q414", nationalityName: "Argentina", position: "MID", birthYear: 1960, activeFrom: 1976, activeTo: 1997, fame: 176, shirtColours: ["#77B5FE","#FFFFFF","#FFFF00"]},
  {id: "Q142794", name: "Neymar", aliases: ["Neymar Jr.","Neymar Júnior","Neymar da Silva Santos Júnior","Νεϊμάρ"], nationalityId: "Q155", nationalityName: "Brazil", position: "MID", birthYear: 1992, activeFrom: 2009, activeTo: 2026, fame: 160, shirtColours: ["#00FF00","#FFFF00","#0000FF"]},
  {id: "Q1835", name: "Zinedine Zidane", aliases: ["Zinedine Yazid Zidane","Ζινεντίν Ζιντάν"], nationalityId: "Q142", nationalityName: "France", position: "MID", birthYear: 1972, activeFrom: 1987, activeTo: 2006, fame: 147, shirtColours: ["#0000FF","#FFFFFF","#FF0000"]},
  {id: "Q10520", name: "David Beckham", aliases: ["David Robert Joseph Beckham","Sir David Robert Joseph Beckham","Sir David Beckham","Ντέιβιντ Μπέκαμ"], nationalityId: "Q21", nationalityName: "England", position: "MID", birthYear: 1975, activeFrom: 1992, activeTo: 2013, fame: 140, shirtColours: ["#FFFFFF","#FF0000"]},
  {id: "Q17163", name: "Johan Cruyff", aliases: ["Hendrik Johannes Cruijff","Johan Cruijff","Γιόχαν Κρόιφ"], nationalityId: "Q55", nationalityName: "Netherlands", position: "MID", birthYear: 1947, activeFrom: 1964, activeTo: 1984, fame: 128, shirtColours: ["#E34234","#FFFFFF","#0047AB"]},
  {id: "Q20110", name: "Francesco Totti", aliases: ["Totti","Φραντσέσκο Τόττι"], nationalityId: "Q38", nationalityName: "Italy", position: "MID", birthYear: 1976, activeFrom: 1991, activeTo: 2017, fame: 126, shirtColours: ["#00FF00","#FFFFFF","#FF0000"]},
  {id: "Q483837", name: "Luka Modrić", aliases: ["Λούκα Μόντριτς"], nationalityId: "Q224", nationalityName: "Croatia", position: "MID", birthYear: 1985, activeFrom: 2001, activeTo: null, fame: 113, shirtColours: ["#FF0000","#FFFFFF","#0000FF"]},
  {id: "Q79983", name: "José Mourinho", aliases: ["José Mário dos Santos Mourinho Félix","The Special One","Mou","Ζοζέ Μουρίνιο"], nationalityId: "Q45", nationalityName: "Portugal", position: "MID", birthYear: 1963, activeFrom: 1980, activeTo: 1987, fame: 112, shirtColours: ["#00FF00","#FF0000","#FFFF00"]},
  {id: "Q83488", name: "Mesut Özil", aliases: ["Μεζούτ Εζίλ"], nationalityId: "Q183", nationalityName: "Germany", position: "MID", birthYear: 1988, activeFrom: 2006, activeTo: 2023, fame: 107, shirtColours: ["#000000","#FF0000","#FFD700"]},
  {id: "Q1354960", name: "Mohamed Salah", aliases: ["Mohamed Salah Hamed Mahrous Ghaly","Mo Salah","Μοχάμεντ Σαλάχ","Muhammed Salah"], nationalityId: "Q79", nationalityName: "Egypt", position: "MID", birthYear: 1992, activeFrom: 2010, activeTo: null, fame: 106, shirtColours: ["#FF0000","#FFFFFF","#000000"]},
  {id: "Q43729", name: "Andrés Iniesta", aliases: ["Αντρές Ινιέστα"], nationalityId: "Q29", nationalityName: "Spain", position: "MID", birthYear: 1984, activeFrom: 2000, activeTo: 2024, fame: 105, shirtColours: ["#FF0000","#FFD700"]},
  {id: "Q615", name: "Lionel Messi", aliases: ["Λιονέλ Μέσι"], nationalityId: "Q414", nationalityName: "Argentina", position: "FWD", birthYear: 1987, activeFrom: 2003, activeTo: 2026, fame: 228, shirtColours: ["#77B5FE","#FFFFFF","#FFFF00"]},
  {id: "Q12897", name: "Pelé", aliases: ["Edson Arantes do Nascimento","O Rei","Πελέ"], nationalityId: "Q155", nationalityName: "Brazil", position: "FWD", birthYear: 1940, activeFrom: 1953, activeTo: 1977, fame: 185, shirtColours: ["#00FF00","#FFFF00","#0000FF"]},
  {id: "Q21621995", name: "Kylian Mbappé", aliases: ["Kylian Mbappé Lottin","Mbappé","Κιλιάν Εμπαπέ"], nationalityId: "Q142", nationalityName: "France", position: "FWD", birthYear: 1998, activeFrom: 2014, activeTo: null, fame: 134, shirtColours: ["#0000FF","#FFFFFF","#FF0000"]},
  {id: "Q529207", name: "Ronaldo", aliases: ["Ronaldo Nazário","R9","Ρονάλντο","Ronaldo Luis Nazário de Lima"], nationalityId: "Q155", nationalityName: "Brazil", position: "FWD", birthYear: 1976, activeFrom: 1993, activeTo: 2011, fame: 125, shirtColours: ["#00FF00","#FFFF00","#0000FF"]},
  {id: "Q46896", name: "Zlatan Ibrahimović", aliases: ["Ζλάταν Ιμπραχίμοβιτς"], nationalityId: "Q34", nationalityName: "Sweden", position: "FWD", birthYear: 1981, activeFrom: 1999, activeTo: 2023, fame: 120, shirtColours: ["#0000FF","#FFFF00"]},
  {id: "Q39444", name: "Ronaldinho", aliases: ["Ronaldo de Assis Moreira","Ronaldinho Gaucho","ronaldinho:Touch of Gold","Ροναλντίνιο"], nationalityId: "Q155", nationalityName: "Brazil", position: "FWD", birthYear: 1980, activeFrom: 1997, activeTo: 2026, fame: 115, shirtColours: ["#00FF00","#FFFF00","#0000FF"]},
  {id: "Q44980", name: "Alex Ferguson", aliases: ["Άλεξ Φέργκιουσον"], nationalityId: "Q22", nationalityName: "Scotland", position: "FWD", birthYear: 1941, activeFrom: 1957, activeTo: 1974, fame: 114, shirtColours: ["#0000FF","#FFFFFF"]},
  {id: "Q26517", name: "Luis Suárez", aliases: ["Luis Alberto Suárez","Luis Alberto Suárez Díaz","Λουίς Σουάρες"], nationalityId: "Q77", nationalityName: "Uruguay", position: "FWD", birthYear: 1987, activeFrom: 2005, activeTo: null, fame: 113, shirtColours: ["#FFFFFF","#0000FF","#FFD700"]},
  {id: "Q1912", name: "Karim Benzema", aliases: ["Karim Mostafa Benzema","Καρίμ Μπενζεμά"], nationalityId: "Q142", nationalityName: "France", position: "FWD", birthYear: 1987, activeFrom: 2004, activeTo: 2026, fame: 108, shirtColours: ["#0000FF","#FFFFFF","#FF0000"]},
  {id: "Q151269", name: "Robert Lewandowski", aliases: ["Ρόμπερτ Λεβαντόφσκι"], nationalityId: "Q36", nationalityName: "Poland", position: "FWD", birthYear: 1988, activeFrom: 2006, activeTo: null, fame: 106, shirtColours: ["#FFFFFF","#DC143C"]},
];
