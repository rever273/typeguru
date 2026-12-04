// Editorial content and calculator labels for the public typing guides.
import { hindiBlog } from "./blog-hi.ts";

export const blog = {
  hi: hindiBlog,
  en: {
    title: "Typing guides", intro: "Practical answers for learning to type with confidence.", back: "All guides", practice: "Start practising", calculator: "WPM calculator", characters: "Characters typed (including spaces)", seconds: "Time in seconds", result: "Gross typing speed", empty: "Enter a character count and a time greater than zero.", source: "Research source", read: "Read guide",
    articles: [
      { slug: "how-to-type-faster", title: "How to type faster: a practical guide", description: "Build typing speed with accurate practice, better habits and targeted exercises.", sections: [
        ["Speed starts with accuracy", "When you chase a speed record, mistakes and corrections can interrupt your rhythm. Begin at a comfortable pace and aim for accuracy. As the movements become familiar, increase your pace gradually rather than forcing it."],
        ["Practise without watching your hands", "Keep your eyes on the screen and return your fingers to a consistent position. If a key is unfamiliar, slow down and find it deliberately. A comfortable posture and relaxed hands matter more than pressing hard."],
        ["Work on the keys that slow you down", "A whole-test average can hide a few troublesome keys. TypeGuru's Key Builder introduces keys gradually and adjusts practice toward keys that need attention. Look at the key report for patterns, then give difficult keys more practice."],
        ["Make practice repeatable", "Short, regular sessions are easier to fit into a day than an occasional marathon. Compare results on similar texts and settings, and watch your accuracy as well as speed. Rest if your hands hurt; practice should feel comfortable."],
        ["Give progress time", "A temporary dip is normal when a new key or harder text appears. Judge progress over several lessons, not a single score. Try a short lesson today and use the result as your own starting point."]
      ] },
      { slug: "average-typing-speed", title: "Average typing speed: what does WPM mean?", description: "Understand typing speed averages, accuracy and why results vary between tests.", sections: [
        ["There is no single universal average", "Typing speed depends on who is tested, the device, the text, the test duration and how errors are counted. A score from one typing site is not necessarily directly comparable with a score from another."],
        ["What one large study found", "In a 2018 study of 168,960 volunteer participants, the mean speed was 51.56 words per minute. These were volunteers using an online typing test, not a random sample of the whole population. Use the figure as context, not a universal benchmark or a measure of your potential."],
        ["How to interpret your result", "WPM usually treats five characters, including spaces, as one standard word. Check whether a test reports gross speed or adjusts for errors. Accuracy and a repeatable result tell you more than the highest number from one attempt."],
        ["Compare yourself fairly", "Use the same device, language, text difficulty and test settings when tracking progress. If you are learning new keys, a lower score can simply mean the exercise is harder. Focus on your own trend and the keys you want to improve."]
      ] },
      { slug: "wpm-calculator", title: "WPM calculator: calculate your typing speed", description: "Calculate gross words per minute from characters typed and elapsed time, and learn the formula.", sections: [
        ["How to calculate WPM", "Count the characters you typed, including spaces, and divide by five to get standard words. Divide that number by the elapsed time in minutes. For example, 250 characters in one minute equals 50 WPM."],
        ["Gross speed and errors", "This calculator shows gross WPM from the character count and time you enter. It does not know which characters were wrong or how a particular typing test applies an error penalty. Net WPM formulas vary, so check the rules of the test you are comparing."],
        ["Make comparisons useful", "Count characters the same way each time, include the full elapsed time, and use similar text and settings. For a broader picture, combine speed with accuracy and repeat the test rather than relying on a single result."]
      ] }
    ]
  },
  ru: {
    title: "Руководства по печати", intro: "Практические советы для уверенного набора текста.", back: "Все статьи", practice: "Начать тренировку", calculator: "Калькулятор WPM", characters: "Введено символов (включая пробелы)", seconds: "Время в секундах", result: "Скорость без учёта ошибок", empty: "Укажите число символов и время больше нуля.", source: "Источник исследования", read: "Читать",
    articles: [
      { slug: "how-to-type-faster", title: "Как печатать быстрее: практическое руководство", description: "Развивайте скорость печати с помощью точной практики и работы над сложными клавишами.", sections: [
        ["Скорость начинается с точности", "Погоня за рекордом приводит к ошибкам и исправлениям, которые сбивают ритм. Начните с комфортного темпа и старайтесь печатать точно. Когда движения станут привычными, постепенно ускоряйтесь."],
        ["Учитесь не смотреть на руки", "Смотрите на экран и возвращайте пальцы в привычное положение. Если клавиша незнакома, замедлитесь и найдите её осознанно. Удобная поза и расслабленные руки важнее силы нажатия."],
        ["Уделяйте внимание сложным клавишам", "Средняя скорость урока может скрывать несколько проблемных клавиш. Key Builder постепенно открывает клавиши и подбирает упражнения с учётом тех, которым нужно больше внимания. Изучайте отчёт и ищите повторяющиеся трудности."],
        ["Тренируйтесь регулярно", "Короткие регулярные занятия проще вписать в день, чем редкие марафоны. Сравнивайте результаты на похожих текстах и настройках, учитывая точность. Если руки болят, отдохните: тренировка должна быть комфортной."],
        ["Дайте себе время", "Временное снижение скорости нормально при появлении новой клавиши или сложного текста. Оценивайте несколько уроков, а не один результат. Начните с короткой тренировки и используйте её как свою точку отсчёта."]
      ] },
      { slug: "average-typing-speed", title: "Средняя скорость печати: что означает WPM?", description: "Разбираемся в средней скорости печати, точности и различиях между тестами.", sections: [
        ["Единой средней скорости не существует", "Результат зависит от участников, устройства, текста, длительности теста и учёта ошибок. Показатели разных сайтов не всегда можно напрямую сравнивать."],
        ["Результаты крупного исследования", "В исследовании 2018 года с 168 960 добровольцами средняя скорость составила 51,56 слова в минуту. Участники проходили онлайн-тест добровольно: это не случайная выборка всего населения. Используйте число для ориентира, а не как универсальную норму."],
        ["Как понимать результат", "Обычно за одно условное слово принимают пять символов, включая пробелы. Уточните, показывает ли тест скорость без поправки или учитывает ошибки. Точность и повторяемость важнее одного рекордного результата."],
        ["Сравнивайте результаты честно", "Для отслеживания прогресса используйте одно устройство, язык, сложность текста и настройки. При изучении новых клавиш скорость может снизиться из-за сложности задания. Следите за собственным прогрессом и сложными клавишами."]
      ] },
      { slug: "wpm-calculator", title: "Калькулятор WPM: рассчитайте скорость печати", description: "Рассчитайте скорость по числу символов и времени и узнайте формулу WPM.", sections: [
        ["Как рассчитать WPM", "Разделите число введённых символов, включая пробелы, на пять: получится число условных слов. Затем разделите его на время в минутах. Например, 250 символов за минуту дают 50 WPM."],
        ["Скорость и ошибки", "Калькулятор показывает скорость по введённому числу символов и времени без поправки на ошибки. Он не знает, какие символы были неверными. Формулы скорости с учётом ошибок различаются: проверяйте правила теста."],
        ["Сравнивайте одинаковые условия", "Каждый раз считайте символы одинаково, учитывайте всё затраченное время и используйте похожие тексты и настройки. Для полной картины учитывайте точность и повторите тест."]
      ] }
    ]
  },
  es: {
    title: "Guías de mecanografía", intro: "Consejos prácticos para escribir con confianza.", back: "Todas las guías", practice: "Empezar a practicar", calculator: "Calculadora de PPM", characters: "Caracteres escritos (incluidos espacios)", seconds: "Tiempo en segundos", result: "Velocidad bruta", empty: "Introduce los caracteres y un tiempo mayor que cero.", source: "Fuente del estudio", read: "Leer guía",
    articles: [
      { slug: "how-to-type-faster", title: "Cómo escribir más rápido: guía práctica", description: "Mejora tu velocidad con práctica precisa y ejercicios para las teclas difíciles.", sections: [
        ["La velocidad empieza con la precisión", "Perseguir un récord puede provocar errores y correcciones que interrumpen el ritmo. Empieza a un ritmo cómodo y busca precisión. Cuando los movimientos sean familiares, aumenta la velocidad poco a poco."],
        ["Practica sin mirar las manos", "Mira la pantalla y vuelve a colocar los dedos en una posición consistente. Si no conoces una tecla, reduce el ritmo y búscala con calma. Una postura cómoda y manos relajadas importan más que pulsar con fuerza."],
        ["Trabaja las teclas difíciles", "La media de una lección puede ocultar unas pocas teclas problemáticas. Key Builder introduce teclas gradualmente y adapta la práctica a las que necesitan atención. Revisa el informe y busca patrones."],
        ["Practica con regularidad", "Las sesiones cortas y regulares son más fáciles de mantener. Compara textos y ajustes similares, y observa la precisión además de la velocidad. Descansa si te duelen las manos."],
        ["Date tiempo", "Es normal bajar de velocidad al aprender una tecla nueva o usar un texto más difícil. Evalúa varias lecciones, no una sola puntuación. Una lección corta puede ser tu punto de partida."]
      ] },
      { slug: "average-typing-speed", title: "Velocidad media de escritura: ¿qué significa PPM?", description: "Comprende las medias de mecanografía, la precisión y las diferencias entre pruebas.", sections: [
        ["No hay una media universal", "La velocidad depende de las personas evaluadas, el dispositivo, el texto, la duración y cómo se cuentan los errores. Los resultados de dos sitios no siempre son directamente comparables."],
        ["Qué encontró un estudio amplio", "En un estudio de 2018 con 168.960 participantes voluntarios, la media fue de 51,56 palabras por minuto. Los participantes realizaron una prueba en línea voluntariamente; no son una muestra aleatoria de toda la población. Toma la cifra como contexto, no como norma universal."],
        ["Cómo interpretar el resultado", "Normalmente, una palabra estándar equivale a cinco caracteres, incluidos los espacios. Comprueba si la prueba muestra velocidad bruta o descuenta errores. La precisión y la constancia aportan más que un único récord."],
        ["Compara en condiciones similares", "Usa el mismo dispositivo, idioma, dificultad y ajustes. Al aprender teclas nuevas, una puntuación más baja puede reflejar un ejercicio más difícil. Observa tu propia evolución y las teclas que quieres mejorar."]
      ] },
      { slug: "wpm-calculator", title: "Calculadora de PPM: calcula tu velocidad de escritura", description: "Calcula palabras por minuto a partir de caracteres y tiempo, y descubre la fórmula.", sections: [
        ["Cómo calcular las PPM", "Divide los caracteres escritos, incluidos los espacios, entre cinco para obtener palabras estándar. Divide ese número entre el tiempo en minutos. Por ejemplo, 250 caracteres en un minuto equivalen a 50 PPM."],
        ["Velocidad bruta y errores", "Esta calculadora muestra la velocidad bruta según los caracteres y el tiempo introducidos. No identifica los errores ni aplica penalizaciones. Las fórmulas de velocidad neta varían según la prueba."],
        ["Compara resultados útiles", "Cuenta los caracteres de la misma manera, incluye todo el tiempo y usa textos y ajustes similares. Considera también la precisión y repite la prueba para obtener una mejor visión."]
      ] }
    ]
  },
  zh: {
    title: "打字指南", intro: "实用建议，帮助你更自信地练习打字。", back: "所有指南", practice: "开始练习", calculator: "WPM 计算器", characters: "输入字符数（包括空格）", seconds: "用时（秒）", result: "未扣错速度", empty: "请输入字符数和大于零的时间。", source: "研究来源", read: "阅读指南",
    articles: [
      { slug: "how-to-type-faster", title: "如何提高打字速度：实用指南", description: "通过准确练习、良好习惯和针对性训练提高打字速度。", sections: [
        ["速度从准确开始", "一味追求速度可能增加错误和修改，打乱节奏。先以舒适的速度准确输入，熟悉动作后再逐步加快。"],
        ["练习不看手", "看着屏幕，让手指回到稳定的位置。遇到不熟悉的按键时放慢速度，认真寻找。舒适的姿势和放松的双手比用力按键更重要。"],
        ["针对困难按键练习", "整节课的平均速度可能掩盖少数困难按键。Key Builder 会逐渐引入按键，并调整练习以关注需要更多训练的按键。查看按键报告，寻找反复出现的问题。"],
        ["保持规律练习", "短时间、规律的练习比偶尔长时间训练更容易坚持。比较相似文本和设置下的结果，同时关注准确率。如果手部疼痛，请休息。"],
        ["给自己时间", "学习新按键或输入更难的文本时，速度暂时下降很正常。观察多节课的变化，而不是只看一次成绩。今天的一次短练习就可以作为起点。"]
      ] },
      { slug: "average-typing-speed", title: "平均打字速度是多少？了解 WPM", description: "了解打字速度平均值、准确率以及不同测试结果的区别。", sections: [
        ["没有统一的平均值", "打字速度取决于受试人群、设备、文本、测试时长和错误计算方式。不同网站的成绩不一定可以直接比较。"],
        ["一项大型研究的结果", "2018 年一项包含 168,960 名志愿者的研究中，平均速度为每分钟 51.56 个标准词。参与者自愿完成在线测试，并非全体人口的随机样本。这个数字可作参考，而不是普遍标准。"],
        ["如何理解成绩", "WPM 通常将五个字符（包括空格）视为一个标准词。查看测试显示的是未扣错速度还是考虑错误后的速度。准确率和稳定性比单次最高成绩更有意义。"],
        ["公平比较", "追踪进步时使用相同设备、语言、文本难度和测试设置。学习新按键时分数较低，可能只是因为练习更难。关注自己的变化趋势和需要改进的按键。"]
      ] },
      { slug: "wpm-calculator", title: "WPM 计算器：计算你的打字速度", description: "根据字符数和用时计算每分钟标准词数，并了解计算公式。", sections: [
        ["如何计算 WPM", "将输入字符数（包括空格）除以五，得到标准词数，再除以用时（分钟）。例如，一分钟输入 250 个字符等于 50 WPM。"],
        ["未扣错速度与错误", "此计算器根据输入的字符数和时间计算未扣错速度，不识别错误字符，也不应用错误惩罚。不同测试的净速度公式可能不同。"],
        ["让比较更有意义", "每次用相同方式计算字符，计入完整时间，并使用相似的文本和设置。结合准确率并重复测试，可以获得更全面的结果。"]
      ] }
    ]
  }
} as const;
