export const animals = { lynx:'Ryś', fox:'Lis', wolf:'Wilk', panda:'Panda ruda', owl:'Sowa', otter:'Wydra' };
export const rarity = ['Zwykła','Rzadka','Epicka','Legendarna'];
export const slots = { neck:'Dodatki', head:'Nakrycia głowy', back:'Plecaki', hand:'W łapie', body:'Ubrania', glow:'Efekty', face:'Twarz', crown:'Korony' };
const rules = {
 reviews:['Nauka','Potwierdzone oceny kierunków'],
 days:['Regularność','Różne dni nauki'],
 paid:['Nauka','Kierunki nagrodzone XP'],
 packs:['Nauka','Porcje po 5 kierunków nagrodzonych XP'],
 streak:['Regularność','Kolejne dni nauki'],
 goals:['Regularność','Dni z minimum 10 nagrodzonymi kierunkami'],
 level:['Nauka','Osiągnięty poziom'],
 type:['Ćwiczenia','Poprawne tłumaczenia we wpisywaniu'],
 listen:['Ćwiczenia','Poprawne tłumaczenia w słuchaniu'],
 combo:['Ćwiczenia','Kolejne poprawne odpowiedzi w ćwiczeniach'],
 decks:['Tworzenie','Własne zestawy'],
 cards:['Tworzenie','Fiszki we własnych zestawach'],
 return:['Regularność','Powrót po co najmniej 7 pełnych dniach przerwy'],
 week1:['Ranking','Wygrana w zakończonym tygodniu'],
 week3:['Ranking','Trzecie miejsce w zakończonym tygodniu'],
 week2:['Ranking','Drugie miejsce w zakończonym tygodniu'],
 month1:['Ranking','Wygrana w zakończonym miesiącu'],
};
// Stable badge IDs double as entitlements. Artwork uses permanent atlas indices.
export const catalog = [
 ['first','Pierwsza ocena','reviews',1,0,'neck','Turkusowa mucha'],
 ['three','3 dni nauki','days',3,0,'neck','Czerwona chusta'],
 ['fifty','50 nagrodzonych kierunków','paid',50,1,'neck','Złoty medal'],
 ['spark','Iskra odkrywcy','packs',1,0,'head','Kapelusz odkrywcy'],
 ['map','Kartograf wiedzy','packs',10,0,'back','Plecak podróżnika'],
 ['world','Wielka ekspedycja','packs',50,1,'hand','Globus badacza'],
 ['guard','Strażnik biblioteki','packs',100,2,'body','Kamizelka kustosza'],
 ['fire','Rozpalony umysł','reviews',25,0,'glow','Iskry ogniska'],
 ['potion','Alchemik pamięci','reviews',100,1,'hand','Magiczna fiolka'],
 ['castle','Architekt wspomnień','reviews',500,2,'hand','Kryształowy kompas'],
 ['memory','Niezapomniany','reviews',1000,3,'head','Kapelusz maga'],
 ['sun','Trzy wschody słońca','streak',3,0,'face','Słoneczne okulary'],
 ['peaks','Siedem horyzontów','streak',7,1,'back','Plecak alpinisty'],
 ['torch','Nieugaszony płomień','streak',14,2,'neck','Szalik polarnika'],
 ['moon','Księżyc wytrwałości','streak',30,3,'neck','Szalik z konstelacjami'],
 ['goal','Kompas celu','goals',1,0,'hand','Kompas żeglarza'],
 ['horizon','Łowca horyzontów','goals',10,1,'hand','Lornetka odkrywcy'],
 ['steel','Żelazna konsekwencja','goals',30,2,'head','Stalowy hełm'],
 ['words','Władca słów','level',5,0,'hand','Zwój słów'],
 ['sage','Mędrzec atelier','level',10,1,'face','Okulary profesora'],
 ['nova','Gwiazda wiedzy','level',25,2,'glow','Gwiezdny pył'],
 ['legend','Legenda Curious Worlds','level',50,3,'body','Peleryna smoka'],
 ['quill','Pióro mistrza','type',50,1,'hand','Złote pióro'],
 ['echo','Echo lasu','listen',50,1,'face','Słuchawki podróżnika'],
 ['flash','Błyskawiczny umysł','combo',5,0,'head','Daszek sprintera'],
 ['snow','Lawina wiedzy','combo',20,2,'glow','Błyskawice'],
 ['planet','Twórca światów','decks',5,0,'hand','Balon planety'],
 ['library','Biblioteka bez granic','cards',100,1,'hand','Księga podróży'],
 ['phoenix','Powrót feniksa','return',1,1,'body','Płaszcz feniksa'],
 ['summit','Na szczycie świata','week1',1,2,'crown','Korona tygodnia'],
 ['bronze','Brązowy laur','week3',1,1,'crown','Brązowy wieniec'],
 ['silver','Srebrna korona','week2',1,1,'crown','Srebrna korona'],
 ['royal','Korona mistrzów','month1',1,3,'crown','Korona miesiąca'],
].map(([id,name,metric,target,tier,slot,item],art)=>{
 const [category,rule]=rules[metric];
 return {id,name,metric,target,tier,slot,item,art,category,description:target===1?rule:rule+' · '+target,
   detail:slots[slot]+' · Pamiątka za osiągnięcie „'+name+'”.'};
});
export const byId = new Map(catalog.map(b=>[b.id,b]));
export const mount = slot => slot==='crown'?'head':slot;
export function equip(items,badge) {
 return [...items.filter(id=>mount(byId.get(id).slot)!==mount(badge.slot)),badge.id];
}
