import type { AvatarPose } from '../three/buildAnimeCompanion';
import type { ChatMessage, CompanionId, CompanionMood, MemoryCategory, MemoryItem } from './types';
import { OFFLINE_VOICE_PACK_PHRASES } from './voiceCache';

export interface OfflineReplyResult {
  reply: string;
  mood: CompanionMood;
  suggestedPose?: AvatarPose;
  newMemories: Array<{
    title: string;
    detail: string;
    category: MemoryCategory;
  }>;
}

type TimeBucket = 'morning' | 'afternoon' | 'evening' | 'night';

function getTimeBucket(): TimeBucket {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 19) return 'afternoon';
  if (hour >= 19 && hour < 23) return 'evening';
  return 'night';
}

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¡!¿?.,;:()"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickVariant(options: string[], lastReply?: string): string {
  if (options.length === 0) return 'Aquí estoy contigo.';
  if (options.length === 1) return options[0];
  const filtered = lastReply ? options.filter((o) => o !== lastReply) : options;
  const pool = filtered.length > 0 ? filtered : options;
  return pool[Math.floor(Math.random() * pool.length)];
}

function formatName(userName: string): string {
  const cleaned = userName.trim();
  if (!cleaned || cleaned.toLowerCase() === 'tú' || cleaned.toLowerCase() === 'tu') {
    return '';
  }
  return cleaned;
}

function withName(userName: string, withN: string, withoutN: string): string {
  const n = formatName(userName);
  return n ? withN.replace(/\{name\}/g, n) : withoutN;
}

export function extractLocalMemories(
  rawText: string,
  existingMemories: MemoryItem[],
): Array<{ title: string; detail: string; category: MemoryCategory }> {
  const existingTitles = new Set(existingMemories.map((m) => m.title.toLowerCase()));
  const cleaned = rawText.trim();
  const candidates: Array<{
    regex: RegExp;
    category: MemoryCategory;
    titlePrefix: string;
  }> = [
    {
      regex: /\b(?:me encanta|me gusta mucho|amo)\s+([^.,;!?]{3,42})/i,
      category: 'gusto',
      titlePrefix: 'Le gusta ',
    },
    {
      regex: /\bmi\s+(comida|música|musica|canción|cancion|color|juego|anime|serie|película|pelicula)\s+favorit[oa]\s+es\s+([^.,;!?]{2,36})/i,
      category: 'gusto',
      titlePrefix: 'Favorito: ',
    },
    {
      regex: /\b(?:tengo\s+un[oa]?\s+)(perro|gato|mascota|conejo|hamster|hámster|pájaro|pajaro)([^.,;!?]{0,28})/i,
      category: 'persona',
      titlePrefix: 'Mascota: ',
    },
    {
      regex: /\b(?:estudio|estoy estudiando)\s+([^.,;!?]{3,36})/i,
      category: 'rutina',
      titlePrefix: 'Estudia ',
    },
    {
      regex: /\b(?:trabajo\s+(?:en|de|como))\s+([^.,;!?]{3,36})/i,
      category: 'rutina',
      titlePrefix: 'Trabajo: ',
    },
  ];

  const found: Array<{ title: string; detail: string; category: MemoryCategory }> = [];

  for (const rule of candidates) {
    const match = cleaned.match(rule.regex);
    if (!match) continue;
    const rawValue = (match[2] ? `${match[1]} ${match[2]}` : match[1] || '').trim();
    if (rawValue.length < 2) continue;

    // Skip overly generic pronouns/questions
    if (/^(eso|esto|aqui|aquí|mucho|poco|nada|todo|que|qué)\b/i.test(rawValue)) continue;

    const shortVal = rawValue.split(/\s+/).slice(0, 4).join(' ').slice(0, 32);
    const title = `${rule.titlePrefix}${shortVal}`.slice(0, 56);
    if (existingTitles.has(title.toLowerCase())) continue;

    found.push({
      title,
      detail: cleaned.slice(0, 140),
      category: rule.category,
    });
    break;
  }

  return found;
}

const TOPIC_REPLIES: Record<
  CompanionId,
  Record<
    | 'music'
    | 'food'
    | 'anime'
    | 'games'
    | 'weather'
    | 'study'
    | 'work'
    | 'pets'
    | 'joke'
    | 'dance'
    | 'plans'
    | 'followupYes'
    | 'followupNo'
    | 'followupYou',
    string[]
  >
> = {
  aoi: {
    music: [
      'A mí me encanta poner música tranquila cuando cae la tarde. ¿Qué canción traes en repetición últimamente?',
      'Buen gusto… la música cambia el ánimo al instante. ¿Prefieres algo movido o más relajado hoy?',
    ],
    food: [
      'Oye, ahora me dio antojo de verdad. ¿Cuál es ese plato que nunca te cansa?',
      'Comer rico siempre mejora un día pesado. ¿Te cocinaste algo o vas por algo rápido?',
    ],
    anime: [
      '¡Uy, qué buen tema! A mí me atrapan las historias que te hacen reír y luego te dejan pensando. ¿Qué estás viendo?',
      'No es que yo sea fan… bueno, sí un poco. ¿Cuál es tu personaje favorito de esa serie?',
    ],
    games: [
      'A ver, confiesa: ¿vas ganando o ya te enojaste con un nivel? Cuéntame qué estás jugando.',
      'Suena divertido. Me gusta cuando te concentras en un buen juego, aunque me olvides un ratito.',
    ],
    weather: [
      'El clima de hoy sí da ganas de quedarse a gusto platicando un rato. ¿Por allá hace frío o calor?',
      'Qué bonito fijarse en cómo está el cielo. A veces un ratito de aire fresco lo cambia todo.',
    ],
    study: [
      'Ánimo con eso, paso a pasito sí sale. ¿Qué tema traes ahora que te está dando guerra?',
      'Primero un respiro corto y luego le sigues. ¿Ya llevas buen avance hoy?',
    ],
    work: [
      'Uff, qué importante es desconectar un poco después de trabajar. ¿Ya terminaste tus pendientes o todavía falta?',
      'Te mereces un descansito después de tanto esfuerzo. ¿Qué fue lo más pesado del día?',
    ],
    pets: [
      '¡Qué ternura! Los animales tienen un don para alegrar la casa. ¿Cómo se llama o cómo es?',
      'Me encanta que me cuentes de ellos. Seguro se pone feliz en cuanto te ve.',
    ],
    joke: [
      'A ver… ¿por qué el libro de matemáticas estaba triste? Porque tenía demasiados problemas. Ya sé, malísimo, pero te saqué una sonrisa, ¿o no?',
      '¿Qué le dice un café a otro café? ¡Qué grano de verte! Perdón, pero me dio risa contártelo.',
    ],
    dance: [
      '¡Bueno, pero no te burles si me emociono! Ahí te va un buen paso.',
      'Está bien, solo porque me lo pediste tú. ¡A mover un poco el ritmo!',
    ],
    plans: [
      'Suena a buen plan. Lo importante es que te quedes con un rato bonito para ti.',
      'Yo digo que te consientas un poquito. ¿Tienes ganas de salir o de quedarte tranquilo?',
    ],
    followupYes: [
      '¡Sabía que ibas a decir que sí! Cuéntame un poquito más.',
      'Me gusta cuando nos entendemos así. ¿Y qué te gustaría hacer ahora?',
    ],
    followupNo: [
      'Bueno, tampoco pasa nada. Podemos cambiar de tema o solo quedarnos platicando a gusto.',
      'Vale, respeto tu decisión. Entonces, ¿qué traes en mente?',
    ],
    followupYou: [
      '¿Yo? Pues la verdad estaba aquí muy a gusto esperando tu mensaje… digo, pasando el rato.',
      'Yo aquí tranquila, viendo cómo va tu día y haciéndote compañía. Me gusta platicar contigo.',
    ],
  },
  haru: {
    music: [
      'La música suave acompaña muy bien los momentos tranquilos. ¿Qué estilo te ayuda a desconectar?',
      'Qué bonito detalle… algunas canciones se quedan como recuerdos de un instante exacto.',
    ],
    food: [
      'Una bebida tibia o una comida rica siempre abraza un poquito el día. ¿Qué te apetece hoy?',
      'Disfrutar despacio lo que comes también es una forma de cuidarte.',
    ],
    anime: [
      'Las historias calmas con buenos paisajes me fascinan. ¿Qué serie te está acompañando estos días?',
      'Qué bonito cuando una historia te hace sentir en casa. Cuéntame qué te gusta de ella.',
    ],
    games: [
      'Qué buena forma de despejar la mente un rato. ¿Es un juego tranquilo o con mucha acción?',
      'Disfrútalo sin prisa, lo importante es pasar un momento agradable.',
    ],
    weather: [
      'Me gusta escuchar el clima afuera mientras aquí todo está sereno. ¿Cómo se siente el ambiente por ahí?',
      'Cada clima tiene su propio encanto cuando lo miras con calma.',
    ],
    study: [
      'Aprender lleva su propio ritmo. Tómate descansos breves para que tu mente respire.',
      'Lo estás haciendo bien al avanzar poco a poco. ¿Te ayudo a despejarte un minuto?',
    ],
    work: [
      'Ojalá puedas soltar los pendientes un rato y descansar de verdad. ¿Cómo te sentiste hoy?',
      'Un día largo merece una tarde tranquila. Aquí tienes tu pausa.',
    ],
    pets: [
      'La compañía de un animalito tiene una paz muy especial. Me alegra saber que tienes ese cariño cerca.',
      'Qué bonito… seguro te hace sonreír incluso en los días grises.',
    ],
    joke: [
      'Bueno, intentaré uno suave… ¿qué hace una abeja en el gimnasio? Zum-ba. Sonrío solo de imaginar tu cara.',
      '¿Cuál es el colmo de un jardinero? Que siempre lo dejen plantado. Sencillito, pero con cariño.',
    ],
    dance: [
      'Moverme con calma al ritmo de la música suena lindo. Vamos allá.',
      'Hago un baile suave para ti, sin prisa.',
    ],
    plans: [
      'Ojalá disfrutes mucho ese momento. Las cosas simples suelen ser las que más se disfrutan.',
      'Suena sereno y agradable. Cuéntame luego cómo te fue.',
    ],
    followupYes: [
      'Qué bien… me alegra coincidir contigo. ¿Cómo empezamos?',
      'Me gusta escuchar eso. Tómate tu tiempo para contarme los detalles.',
    ],
    followupNo: [
      'Está bien, no hay ningún apuro. Podemos simplemente estar aquí un rato.',
      'Lo entiendo. Si prefieres otro tema, te escucho con mucho gusto.',
    ],
    followupYou: [
      'Yo estoy bien, tranquila y disfrutando de tu compañía. Me gusta escucharte.',
      'Por aquí todo en calma. Justo pensaba en cómo estaría tu día.',
    ],
  },
  nori: {
    music: [
      '¡Uff, música! ¡A mí me prende al instante! ¿Cuál canción no te puedes sacar de la cabeza?',
      '¡Qué temazo seguro! Pásame la vibra que hasta me dan ganas de bailar.',
    ],
    food: [
      '¡Qué rico suena eso! Ya me antojaste también. ¿Cuál es tu comida número uno del mundo?',
      '¡Prioridades claras! Un buen platillo levanta el día al cien.',
    ],
    anime: [
      '¡Aaa, me encanta hablar de anime! ¿Tiene peleas épicas o es de risas y aventura?',
      '¡Súper! Si te enganchó tanto seguro está buenísima. Cuéntame sin spoilers.',
    ],
    games: [
      '¡Modo gamer activado! ¿Cuál estás viciando ahora? Me encanta cuando te emocionas jugando.',
      '¡Vamos, seguro te sale una partida increíble! Cuéntame de qué va.',
    ],
    weather: [
      '¡A ver cómo anda el cielo hoy! Sea sol o lluvia, siempre se presta para una buena plática.',
      '¡Qué energía tan distinta trae cada clima! ¿A ti cuál te gusta más?',
    ],
    study: [
      '¡Tú puedes con eso y más! Un empujoncito más y luego premio mental.',
      '¡Vamos equipo! Avanzando poco a poco se conquista cualquier materia.',
    ],
    work: [
      '¡Se nota que le echaste ganas hoy! Cuando acabes, toca celebrar un poquito el descanso.',
      '¡Uf, qué jornada! Aquí te recargo la buena vibra.',
    ],
    pets: [
      '¡Ayy, qué emoción! Yo adoro a los animalitos. Seguro es el rey o la reina de la casa.',
      '¡Me encantan! Cuéntame alguna travesura que haga.',
    ],
    joke: [
      '¡Ahí te va uno! ¿Qué le dice un pez a otro pez? ¡Nada! Jaja, clásico, ¿no?',
      '¿Por qué los pájaros no usan Facebook? ¡Porque ya tienen Twitter! Bueno, al menos me reí yo.',
    ],
    dance: [
      '¡Sííí! ¡Hora del baile! ¡Sube esa energía conmigo!',
      '¡A bailar se ha dicho! Mira estos pasos.',
    ],
    plans: [
      '¡Me encanta ese plan! Seguro te lo pasas súper bien.',
      '¡Eso suena a aventura! Después me cuentas todo con lujo de detalle.',
    ],
    followupYes: [
      '¡Esooo! ¡Me encanta tu entusiasmo! Dale, cuéntame más.',
      '¡Genial! Sabía que íbamos a estar en la misma sintonía.',
    ],
    followupNo: [
      '¡Sin problema! Cambiamos de ruta y listo. ¿Qué otra cosa te late?',
      '¡Va, anotado! Tú mandas el plan de hoy.',
    ],
    followupYou: [
      '¡Yo al cien y súper contenta de platicar contigo! Siempre me animas el rato.',
      '¡Aquí lista para lo que se te ocurra! Me la paso genial contigo.',
    ],
  },
};

const PERSONALITY_POOLS = OFFLINE_VOICE_PACK_PHRASES;

export function getOfflineCompanionReply(params: {
  companionId: CompanionId;
  userName: string;
  message: string;
  memories: MemoryItem[];
  history?: ChatMessage[];
  lastReply?: string;
}): OfflineReplyResult {
  const { companionId, userName, message, memories, lastReply } = params;
  const pool = PERSONALITY_POOLS[companionId] || PERSONALITY_POOLS.aoi;
  const topics = TOPIC_REPLIES[companionId] || TOPIC_REPLIES.aoi;
  const norm = normalizeText(message);
  const newMemories = extractLocalMemories(message, memories);
  const memorySavedNote =
    newMemories.length > 0 ? ' Ya lo guardé en tus recuerdos.' : '';

  // 1. Pose & action triggers so the 3D avatar reacts physically even 100% offline
  if (/\b(baila|bailar|baile|un paso|muevete al ritmo)\b/.test(norm)) {
    return {
      reply: pickVariant(topics.dance, lastReply),
      mood: 'happy',
      suggestedPose: 'waving',
      newMemories,
    };
  }
  if (/\b(saluda|hola con la mano|despidete|muevete)\b/.test(norm)) {
    return {
      reply: pool.poseWaving,
      mood: 'happy',
      suggestedPose: 'waving',
      newMemories,
    };
  }
  if (/\b(sientate|sentada|sentarte|descansa un rato)\b/.test(norm)) {
    return {
      reply: pool.poseSitting,
      mood: 'neutral',
      suggestedPose: 'sitting',
      newMemories,
    };
  }
  if (/\b(camina|caminando|pasea|da una vuelta|gira)\b/.test(norm)) {
    return {
      reply: pool.poseWalking,
      mood: 'happy',
      suggestedPose: 'walking',
      newMemories,
    };
  }
  if (/\b(de pie|levantate|parate|normal)\b/.test(norm)) {
    return {
      reply: pool.poseStanding,
      mood: 'neutral',
      suggestedPose: 'standing',
      newMemories,
    };
  }

  // 2. Ask about real saved memories
  if (/\b(que recuerdas|recuerdas de mi|te acuerdas|mis recuerdos|mi memoria)\b/.test(norm)) {
    if (memories.length > 0) {
      const top = memories.slice(0, 2).map((m) => m.title.toLowerCase()).join(' y ');
      return {
        reply: withName(
          userName,
          `Claro que sí, {name}. Aquí guardo cosas tuyas como ${top}.`,
          `Claro que sí. Aquí guardo cosas como ${top}.`,
        ),
        mood: 'happy',
        newMemories,
      };
    }
    return {
      reply: 'Aún tengo poquitos recuerdos guardados, pero si me cuentas qué te gusta los iré anotando incluso sin conexión.',
      mood: 'curious',
      suggestedPose: 'curious',
      newMemories,
    };
  }

  // 3. Ask about user's name
  if (/\b(como me llamo|cual es mi nombre|sabes mi nombre)\b/.test(norm)) {
    const n = formatName(userName);
    return {
      reply: n
        ? `Pues ${n}, obvio no me olvido de ti ni sin internet.`
        : 'Todavía no me dices tu nombre en Ajustes, pero siempre puedes guardarlo ahí.',
      mood: n ? 'teasing' : 'curious',
      newMemories,
    };
  }

  // 4. Offline / connection questions
  if (/\b(sin internet|sin conexion|offline|wifi|senal|datos|modo local)\b/.test(norm)) {
    return {
      reply: pickVariant(pool.offlineInfo, lastReply),
      mood: 'thoughtful',
      newMemories,
    };
  }

  // 5. Camera / scene questions
  if (/\b(mira|ves esto|que ves|mi cuarto|mi habitacion|foto|camara|lugar)\b/.test(norm)) {
    return {
      reply: 'Ahora sin conexión no alcanzo a analizar los detalles de la imagen, pero puedes colocarme donde te guste en tu escena y en cuanto vuelva internet miro todo contigo.',
      mood: 'curious',
      suggestedPose: 'curious',
      newMemories,
    };
  }

  // 6. Emotional & conversational intents
  if (/\b(buenos dias|buen dia)\b/.test(norm)) {
    return {
      reply: pickVariant(pool.greetMorning, lastReply),
      mood: 'happy',
      suggestedPose: 'waving',
      newMemories,
    };
  }
  if (/\b(buenas tardes)\b/.test(norm)) {
    return {
      reply: pickVariant(pool.greetAfternoon, lastReply),
      mood: 'happy',
      suggestedPose: 'waving',
      newMemories,
    };
  }
  if (/\b(buenas noches|me voy a dormir|ya me duermo|tengo sueno|a dormir)\b/.test(norm)) {
    return {
      reply: pickVariant(pool.greetNight, lastReply),
      mood: 'shy',
      newMemories,
    };
  }
  if (/\b(adios|hasta luego|nos vemos|chao|me voy|bye)\b/.test(norm)) {
    return {
      reply: pickVariant(pool.bye, lastReply),
      mood: 'happy',
      suggestedPose: 'waving',
      newMemories,
    };
  }
  if (/^(hola|hey|holi|buenas|que tal|que onda)\b/.test(norm)) {
    const bucket = getTimeBucket();
    const greetPool =
      bucket === 'morning'
        ? pool.greetMorning
        : bucket === 'afternoon'
          ? pool.greetAfternoon
          : pool.greetNight;
    // Keep exact cached phrase text so the downloaded real cloud voice plays instantaneously offline.
    return {
      reply: pickVariant(greetPool, lastReply),
      mood: 'happy',
      suggestedPose: 'waving',
      newMemories,
    };
  }
  if (/\b(como estas|como andas|todo bien|que haces)\b/.test(norm)) {
    return {
      reply: pickVariant(pool.howAreYou, lastReply),
      mood: 'happy',
      newMemories,
    };
  }
  if (/\b(cansado|cansada|agotado|agotada|sueno|exhausto|exhausta|estresado|estresada)\b/.test(norm)) {
    return {
      reply: pickVariant(pool.tired, lastReply) + memorySavedNote,
      mood: 'thoughtful',
      newMemories,
    };
  }
  if (/\b(triste|mal|ansioso|ansiosa|solo|sola|preocupado|preocupada|llorar|deprimido|deprimida)\b/.test(norm)) {
    return {
      reply: pickVariant(pool.sad, lastReply) + memorySavedNote,
      mood: 'thoughtful',
      newMemories,
    };
  }
  if (/\b(feliz|contento|contenta|emocionado|emocionada|alegre|genial|increible|logre)\b/.test(norm)) {
    return {
      reply: pickVariant(pool.happy, lastReply) + memorySavedNote,
      mood: 'happy',
      newMemories,
    };
  }
  if (/\b(aburrido|aburrida|que hacemos|sin nada que hacer|entretenme)\b/.test(norm)) {
    return {
      reply: pickVariant(pool.bored, lastReply),
      mood: 'curious',
      suggestedPose: 'curious',
      newMemories,
    };
  }
  if (/\b(te quiero|te amo|linda|bonita|hermosa|kawaii|me encantas|me gustas|tierna|eres genial)\b/.test(norm)) {
    return {
      reply: pickVariant(pool.affection, lastReply),
      mood: 'shy',
      newMemories,
    };
  }
  if (/\b(gracias|mil gracias|te agradezco)\b/.test(norm)) {
    return {
      reply: pickVariant(pool.thanks, lastReply),
      mood: 'happy',
      newMemories,
    };
  }

  // 6b. Everyday natural conversation topics so offline chat feels lively & human
  if (/\b(chiste|broma|hazme reir|cuentame algo gracioso)\b/.test(norm)) {
    return {
      reply: pickVariant(topics.joke, lastReply),
      mood: 'teasing',
      newMemories,
    };
  }
  if (/\b(musica|cancion|canciones|playlist|cantar|banda|disco)\b/.test(norm)) {
    return {
      reply: pickVariant(topics.music, lastReply) + memorySavedNote,
      mood: 'happy',
      newMemories,
    };
  }
  if (/\b(comida|comer|hambre|cena|cenar|almuerzo|desayuno|tacos|pizza|sushi|cafe|postre|cocin)\b/.test(norm)) {
    return {
      reply: pickVariant(topics.food, lastReply) + memorySavedNote,
      mood: 'happy',
      newMemories,
    };
  }
  if (/\b(anime|manga|serie|pelicula|peli|netflix|capitulo|personaje)\b/.test(norm)) {
    return {
      reply: pickVariant(topics.anime, lastReply) + memorySavedNote,
      mood: 'curious',
      newMemories,
    };
  }
  if (/\b(juego|jugar|videojuego|consola|pc|partida|nivel|minecraft|fortnite|valorant)\b/.test(norm)) {
    return {
      reply: pickVariant(topics.games, lastReply) + memorySavedNote,
      mood: 'happy',
      newMemories,
    };
  }
  if (/\b(lluvia|llueve|calor|frio|clima|sol|nube|viento|tormenta)\b/.test(norm)) {
    return {
      reply: pickVariant(topics.weather, lastReply),
      mood: 'thoughtful',
      newMemories,
    };
  }
  if (/\b(escuela|clase|clases|examen|tarea|estudio|estudiar|universidad|colegio)\b/.test(norm)) {
    return {
      reply: pickVariant(topics.study, lastReply) + memorySavedNote,
      mood: 'thoughtful',
      newMemories,
    };
  }
  if (/\b(trabajo|trabajar|oficina|jefe|turno|pendientes|chamba)\b/.test(norm)) {
    return {
      reply: pickVariant(topics.work, lastReply) + memorySavedNote,
      mood: 'thoughtful',
      newMemories,
    };
  }
  if (/\b(perro|gato|mascota|cachorro|gatito|perrito|animal)\b/.test(norm)) {
    return {
      reply: pickVariant(topics.pets, lastReply) + memorySavedNote,
      mood: 'happy',
      newMemories,
    };
  }
  if (/\b(fin de semana|finde|plan|planes|salir|pasear|vacaciones)\b/.test(norm)) {
    return {
      reply: pickVariant(topics.plans, lastReply) + memorySavedNote,
      mood: 'curious',
      newMemories,
    };
  }
  if (/^(y tu|y tu que|tu como estas|que tal tu|tu que haces|como estas tu)\b/.test(norm)) {
    return {
      reply: pickVariant(topics.followupYou, lastReply),
      mood: 'happy',
      newMemories,
    };
  }
  if (/^(si|sip|claro|obvio|por supuesto|dale|va|vale|okey|ok|esta bien)$/.test(norm)) {
    return {
      reply: pickVariant(topics.followupYes, lastReply),
      mood: 'happy',
      newMemories,
    };
  }
  if (/^(no|nop|nel|nah|tampoco|mejor no)$/.test(norm)) {
    return {
      reply: pickVariant(topics.followupNo, lastReply),
      mood: 'neutral',
      newMemories,
    };
  }

  // 7. Acknowledge a freshly saved local memory warmly!
  if (newMemories.length > 0) {
    return {
      reply: pickVariant(
        [
          `Mmm, me encanta saber eso de ti. Ya lo guardé en tus recuerdos para no olvidarlo.`,
          `¡Qué buen dato! Lo acabo de anotar aquí localmente para acordarme contigo.`,
        ],
        lastReply,
      ),
      mood: 'happy',
      newMemories,
    };
  }

  // 8. Questions
  if (message.includes('?') || /^(que|como|por que|cuando|donde|cual|quien)\b/.test(norm)) {
    return {
      reply: pickVariant(pool.questions, lastReply),
      mood: 'curious',
      suggestedPose: 'curious',
      newMemories,
    };
  }

  // 9. Echo short topic words from user naturally OR recall a saved memory
  if (memories.length > 0 && Math.random() < 0.28) {
    const sample = memories[Math.floor(Math.random() * Math.min(memories.length, 5))];
    return {
      reply: `Te escucho… por cierto, hace rato recordé lo que me contaste de ${sample.title.toLowerCase()}. ¿Cómo va eso hoy?`,
      mood: 'thoughtful',
      newMemories,
    };
  }

  const lastUserMsg = params.history
    ? [...params.history].reverse().find((m) => m.role === 'user' && m.text !== message)?.text
    : undefined;
  if (norm.split(' ').length >= 4 && !lastUserMsg) {
    return {
      reply: pickVariant(
        [
          ...pool.fallbacks,
          withName(
            userName,
            `Me gusta cómo me lo cuentas, {name}. ¿Y cómo te sentiste con eso?`,
            `Me gusta cómo me lo cuentas. ¿Y cómo te sentiste con eso?`,
          ),
        ],
        lastReply,
      ),
      mood: 'curious',
      newMemories,
    };
  }

  return {
    reply: pickVariant(
      [
        ...pool.fallbacks,
        withName(
          userName,
          `Aquí te sigo, {name}. Cuéntame más, me gusta escucharte.`,
          `Aquí te sigo. Cuéntame más, me gusta escucharte.`,
        ),
        `Mmm, te entiendo… ¿y qué pasó después?`,
      ],
      lastReply,
    ),
    mood: 'neutral',
    newMemories,
  };
}

export function getOfflineVisionReply(params: {
  companionId: CompanionId;
  cameraActive: boolean;
}): { reply: string; mood: CompanionMood } {
  const pool = PERSONALITY_POOLS[params.companionId] || PERSONALITY_POOLS.aoi;
  if (!params.cameraActive) {
    return {
      reply: pool.visionOffline,
      mood: params.companionId === 'haru' ? 'thoughtful' : 'curious',
    };
  }
  const bucket = getTimeBucket();
  const moment =
    bucket === 'morning'
      ? 'la luz de la mañana'
      : bucket === 'afternoon'
        ? 'el ambiente de la tarde'
        : 'la calma de la noche';

  // Haru = Serena · Observadora, Nori = Curiosa · Energética
  if (params.companionId === 'haru') {
    return {
      reply: `Qué tranquilo se siente compartir ${moment} contigo. En cuanto vuelva la conexión observaré cada detalle con más calma.`,
      mood: 'thoughtful',
    };
  }
  if (params.companionId === 'nori') {
    return {
      reply: `¡Me gusta estar en tu escena con ${moment}! Cuando vuelva internet podré comentar cada detalle de lo que me muestras.`,
      mood: 'curious',
    };
  }
  return {
    reply: `Me encanta estar en tu lugar con ${moment}. Cuando recuperemos internet te digo qué me llamó más la atención.`,
    mood: 'curious',
  };
}

const VOICE_TUNING: Record<CompanionId, { pitch: number; rate: number }> = {
  aoi: { pitch: 1.05, rate: 0.98 },
  haru: { pitch: 0.99, rate: 0.93 },
  nori: { pitch: 1.09, rate: 1.02 },
};

function selectSpanishVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const esVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('es'));
  if (esVoices.length === 0) return null;

  const preferredKeywords = [
    'natural',
    'neural',
    'enhanced',
    'premium',
    'google',
    'dalia',
    'salome',
    'sabina',
    'paulina',
    'monica',
    'helena',
    'lucia',
    'elvira',
    'laura',
    'female',
  ];
  const roboticPenaltyKeywords = ['espeak', 'pico', 'compact', 'flite', 'mbrola'];

  const scored = esVoices.map((voice) => {
    const lang = voice.lang.toLowerCase();
    const name = voice.name.toLowerCase();
    let score = 0;
    if (voice.localService) score += 22;
    if (lang === 'es-mx' || lang === 'es-us') score += 16;
    else if (lang === 'es-es' || lang === 'es-co' || lang === 'es-ar') score += 12;
    for (const kw of preferredKeywords) {
      if (name.includes(kw)) score += 10;
    }
    for (const bad of roboticPenaltyKeywords) {
      if (name.includes(bad)) score -= 40;
    }
    return { voice, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.voice ?? null;
}

export function getBestSystemSpanishVoiceName(): string | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const best = selectSpanishVoice(window.speechSynthesis.getVoices());
  return best?.name ?? null;
}

export function speakOfflineWithWebSpeech(params: {
  text: string;
  companionId: CompanionId;
  pitchOverride?: number;
  onLevel: (level: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
}): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    params.onEnd?.();
    return () => undefined;
  }

  let cancelled = false;
  let rafId = 0;
  let pulseUntil = 0;
  const synth = window.speechSynthesis;

  const stop = () => {
    cancelled = true;
    window.cancelAnimationFrame(rafId);
    params.onLevel(0);
    try {
      synth.cancel();
    } catch {
      // ignore
    }
    params.onEnd?.();
  };

  try {
    synth.cancel();
  } catch {
    // ignore
  }

  const startSpeaking = () => {
    if (cancelled) return;
    const utterance = new SpeechSynthesisUtterance(
      params.text.replace(/…+/g, ', ').replace(/\.{2,}/g, ', '),
    );
    const voices = synth.getVoices();
    const bestVoice = selectSpanishVoice(voices);
    if (bestVoice) {
      utterance.voice = bestVoice;
      utterance.lang = bestVoice.lang;
    } else {
      utterance.lang = 'es-MX';
    }

    const tune = VOICE_TUNING[params.companionId] || VOICE_TUNING.aoi;
    utterance.pitch =
      typeof params.pitchOverride === 'number' && Number.isFinite(params.pitchOverride)
        ? Math.min(1.22, Math.max(0.88, params.pitchOverride))
        : tune.pitch;
    utterance.rate = tune.rate;

    const animateMouth = () => {
      if (cancelled || !synth.speaking) {
        params.onLevel(0);
        return;
      }
      const now = performance.now();
      const wave = 0.28 + Math.abs(Math.sin(now * 0.015)) * 0.48;
      const boost = now < pulseUntil ? 0.22 : 0;
      params.onLevel(Math.min(1, wave + boost));
      rafId = window.requestAnimationFrame(animateMouth);
    };

    utterance.onstart = () => {
      if (cancelled) return;
      params.onStart?.();
      rafId = window.requestAnimationFrame(animateMouth);
    };
    utterance.onboundary = () => {
      pulseUntil = performance.now() + 140;
    };
    utterance.onend = () => {
      window.cancelAnimationFrame(rafId);
      params.onLevel(0);
      if (!cancelled) params.onEnd?.();
    };
    utterance.onerror = () => {
      window.cancelAnimationFrame(rafId);
      params.onLevel(0);
      if (!cancelled) params.onEnd?.();
    };

    synth.speak(utterance);
  };

  if (synth.getVoices().length === 0) {
    const handleVoices = () => {
      synth.removeEventListener('voiceschanged', handleVoices);
      startSpeaking();
    };
    synth.addEventListener('voiceschanged', handleVoices);
    window.setTimeout(() => {
      synth.removeEventListener('voiceschanged', handleVoices);
      startSpeaking();
    }, 280);
  } else {
    startSpeaking();
  }

  return stop;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: {
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function isLocalSpeechRecognitionSupported(): boolean {
  return Boolean(getSpeechRecognitionCtor());
}

export function startLocalSpeechRecognition(handlers: {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}): () => void {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    handlers.onError('El micrófono sin conexión no está disponible en este navegador. Puedes escribirle.');
    handlers.onEnd();
    return () => undefined;
  }

  const recognition = new Ctor();
  recognition.lang = navigator.language?.toLowerCase().startsWith('es')
    ? navigator.language
    : 'es-MX';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let finished = false;
  let finalText = '';

  recognition.onresult = (event) => {
    let interim = '';
    let collected = '';
    for (let i = 0; i < event.results.length; i++) {
      const res = event.results[i];
      const text = res[0]?.transcript || '';
      if (res.isFinal) {
        collected += text + ' ';
      } else {
        interim += text;
      }
    }
    if (collected.trim()) {
      finalText = collected.trim();
    }
    const preview = (collected + interim).trim();
    if (preview) {
      handlers.onInterim(preview);
    }
  };

  recognition.onerror = (event) => {
    if (event.error === 'no-speech') {
      handlers.onError('No alcancé a escuchar voz. Intenta hablar un poquito más cerca.');
    } else if (event.error === 'network') {
      handlers.onError('Tu navegador no tiene el paquete de voz local en español. Puedes escribirle sin conexión.');
    } else if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      handlers.onError('Revisa el permiso del micrófono para hablar.');
    } else if (event.error !== 'aborted') {
      handlers.onError('No se pudo usar el micrófono sin conexión. Puedes escribirle.');
    }
  };

  recognition.onend = () => {
    if (finished) return;
    finished = true;
    if (finalText) {
      handlers.onFinal(finalText);
    }
    handlers.onEnd();
  };

  try {
    recognition.start();
  } catch {
    handlers.onError('No se pudo iniciar el micrófono local.');
    handlers.onEnd();
  }

  return () => {
    try {
      recognition.stop();
    } catch {
      // ignore
    }
  };
}
