const lines={
 combo:['Super Ci idzie!','Ale masz tempo!','Co za seria!','Jesteś nie do zatrzymania!','Jedno za drugim!','Słowa same przychodzą!','Piękna seria!'],
 support:['Spróbujemy jeszcze raz!','Od tego są powtórki!','Dasz radę!','Spokojnie, mamy czas.','Wrócimy do tego razem.','Każda próba pomaga.'],
 finish:['Świetna robota!','Kolejna porcja wiedzy zdobyta!','Czas na chwilę odpoczynku.','Dobra robota na dziś!','Udało się dotrzeć do mety!'],
 badge:['Mamy nową odznakę!','Zobacz, co udało Ci się odblokować!','Nowy skarb w kolekcji!','O, coś do garderoby!'],
 level:['Witaj na kolejnym poziomie!','Poziom wyżej!','Kolejny poziom za nami!','Nowy poziom zdobyty!'],
 podium:['Jesteś na podium!','Mamy miejsce na podium!','Trofeum jest Twoje!'],
 winner:['Gratulacje, wygrywasz tygodniową klasyfikację!','Pierwsze miejsce w tym tygodniu!','Tygodniowy puchar jest Twój!'],
 welcome:['Co dziś odkrywamy?','Dobrze Cię widzieć!','Dokąd dziś ruszamy?','Na co masz dziś ochotę?','Gotowi na wyprawę?'],
 goal:['Cel osiągnięty!','Plan na dziś wykonany!','Udało się zrealizować cel!'],
};
export function dialogue(random=Math.random){
 const previous=new Map();
 let last=-Infinity;
 return (name,now)=>{
  const pool=lines[name];
  if(!pool||now-last<(['badge','level','winner','podium','finish'].includes(name)?2200:9000))return '';
  const choices=pool.filter(x=>x!==previous.get(name));
  const line=choices[Math.floor(random()*choices.length)];
  previous.set(name,line);last=now;
  return line;
 };
}
