// Trivia Night: a ready-made quiz so a host can try a game straight away. Written in the plain-lines format that the
// importer reads: "Question | right answer | wrong | wrong | wrong". A right answer alone means type the answer
// (other accepted spellings after a ;), True or False alone means true or false, and ~ before a number means the
// closest number wins.
const SAMPLE_QUIZ = `# Around the World
What is the capital of Australia? | Canberra | Sydney | Melbourne | Perth
Which is the longest river in Africa? | Nile | Congo | Niger | Zambezi
Mount Kilimanjaro is in which country? | Tanzania | Kenya | Uganda | Ethiopia
Which country has the most people? | India | China | United States | Indonesia
The Great Barrier Reef is off the coast of which country? | Australia
What is the smallest country in the world by area? | Vatican City; Vatican; Holy See
Iceland is covered mostly in ice. | False
How many countries are there in South America? | ~12

# Science and Nature
What is the chemical symbol for gold? | Au | Ag | Gd | Go
Which planet has the most moons that we know of? | Saturn | Jupiter | Uranus | Neptune
What is the hardest natural substance? | Diamond | Quartz | Granite | Iron
How many bones are in an adult human body? | ~206
An octopus has three hearts. | True
What gas do plants take in from the air to make food? | Carbon dioxide; CO2
Sound travels faster than light. | False
What is the closest star to Earth? | The Sun; Sun | Proxima Centauri | Sirius | Polaris

# Screen and Music
Which band sang "Bohemian Rhapsody"? | Queen | The Beatles | ABBA | Led Zeppelin
In "The Lion King", what is the name of Simba's father? | Mufasa | Scar | Rafiki | Zazu
How many strings does a standard guitar have? | 6 | 4 | 5 | 7
Which instrument has 88 keys? | Piano
"Titanic" won the Oscar for Best Picture. | True
Which country does the music style reggae come from? | Jamaica | Trinidad and Tobago | Cuba | Brazil
Which superhero is also called the Dark Knight? | Batman
In what year was the first "Toy Story" film released? | ~1995

# Sport and Games
How many players does a football (soccer) team have on the pitch? | 11 | 10 | 9 | 12
In which sport would you see a "googly"? | Cricket | Baseball | Tennis | Golf
How many rings are on the Olympic flag? | ~5
Which country has won the most men's football World Cups? | Brazil | Germany | Italy | Argentina
A marathon is longer than 40 kilometres. | True
In chess, which piece can only move diagonally? | Bishop
How many points is the black ball worth in snooker? | 7 | 5 | 6 | 10
Usain Bolt is from which country? | Jamaica | Trinidad and Tobago | United States | Barbados
`;
