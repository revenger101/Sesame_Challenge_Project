import type { AppRole } from '../../domain/models';

/**
 * User guides, in French: one per audience. Shown by the « Aide » page and
 * turned into PDFs by scripts/guides-pdf.ts, so both always say the same thing.
 *
 * Keep them true to the screens: button and menu names are quoted « like this »
 * exactly as the app shows them. Change a guide whenever a screen changes.
 */

export type GuideId = 'debut' | 'etudiant' | 'encadrant' | 'evaluateur' | 'expert' | 'coordination' | 'questions';

export interface GuideTopic {
  /** Anchor in the page, and key of its screenshot in the PDF. */
  id: string;
  title: string;
  intro?: string;
  /** Numbered: things to do in this order. */
  steps?: readonly string[];
  /** Bulleted: facts and options. */
  points?: readonly string[];
  /** Highlighted remark under the topic. */
  note?: string;
}

export interface Guide {
  id: GuideId;
  /** Tab label. */
  label: string;
  /** Title of the guide and of its PDF. */
  title: string;
  /** Who it is for, in one sentence. */
  summary: string;
  icon: string;
  /** Roles opening on this guide by default. */
  roles: readonly AppRole[];
  topics: readonly GuideTopic[];
}

const FIRST_STEPS: Guide = {
  id: 'debut',
  label: 'Premiers pas',
  title: 'Premiers pas',
  summary: 'Pour tout le monde : créer son compte, installer l’application et recevoir les notifications.',
  icon: 'rocket-outline',
  roles: [],
  topics: [
    {
      id: 'compte',
      title: 'Créer son compte',
      intro:
        'La coordination inscrit chaque participant avant l’ouverture. Utilisez l’adresse qu’elle vous a communiquée, en général votre adresse SESAME.',
      steps: [
        'Ouvrez l’application, puis touchez « Créer mon compte ».',
        'Le plus simple : touchez le bouton Google et choisissez votre compte SESAME. Il n’y a ni mot de passe à choisir ni adresse à vérifier.',
        'Sinon, saisissez votre adresse e-mail et un mot de passe d’au moins 8 caractères, deux fois, puis touchez « Créer le compte ».',
        'Ouvrez le lien de vérification reçu par e-mail (regardez aussi dans les indésirables), puis revenez dans l’application et touchez « J’ai cliqué sur le lien ».',
      ],
      note: 'Vos rôles et votre équipe apparaissent automatiquement : vous n’avez rien d’autre à renseigner.',
    },
    {
      id: 'connexion',
      title: 'Se connecter',
      steps: [
        'Sur l’écran « Connexion », touchez le bouton Google, ou saisissez votre adresse et votre mot de passe puis touchez « Se connecter ».',
        'Mot de passe oublié : touchez « Mot de passe oublié ? » et suivez le lien reçu par e-mail.',
        'Pour changer de mot de passe plus tard : ouvrez « Moi » (votre avatar en haut à droite), puis « Changer mon mot de passe ».',
      ],
    },
    {
      id: 'installer',
      title: 'Installer l’application',
      intro:
        'Le site fonctionne dans n’importe quel navigateur, mais l’application installée est plus pratique. La page « Installer l’application sur mon téléphone », sous le formulaire de connexion, détaille chaque étape.',
      points: [
        'Android : téléchargez l’application Android depuis cette page. C’est la seule version qui envoie un rappel avant chaque activité, même application fermée.',
        'Android, sans téléchargement : dans Chrome, menu « ⋮ » puis « Ajouter à l’écran d’accueil ».',
        'iPhone : dans Safari, bouton Partager, puis « Sur l’écran d’accueil ». Reconnectez-vous ensuite dans l’application installée.',
      ],
    },
    {
      id: 'notifications',
      title: 'Recevoir les notifications',
      intro:
        'L’application vous prévient des invitations, des nouvelles activités, des changements d’horaire et des messages de la coordination.',
      steps: [
        'Ouvrez « Moi » : votre avatar en haut à droite (sur ordinateur, « Moi » dans le menu).',
        'À côté de « Notifications », touchez « Activer » et acceptez la demande du téléphone ou du navigateur.',
        'Dans l’application Android, laissez « Rappels avant mes activités » activé. Pour être prévenu à la minute près, touchez « Recevoir à l’heure exacte ».',
      ],
      note: 'Sur iPhone, les notifications n’arrivent que dans l’application installée sur l’écran d’accueil. Tous les messages restent aussi dans « Messages ».',
    },
    {
      id: 'navigation',
      title: 'Se repérer',
      points: [
        '« Accueil » : votre prochaine activité et un résumé de ce qui vous concerne.',
        '« Agenda » : vos ateliers, rendez-vous et évaluations, à venir ou passés, avec l’horaire et la salle.',
        '« Messages » : tous les messages reçus. Le nombre de messages non lus s’affiche sur l’icône.',
        'Sur téléphone, les pages principales sont dans la barre du bas. Votre avatar, en haut à droite, ouvre « Moi » : profil, notifications, apparence, aide et déconnexion. La coordination trouve ses autres outils dans l’onglet « Plus ». Sur ordinateur, tout est dans le menu de gauche.',
        '« Moi » › « Apparence » : « Clair », « Sombre » ou « Automatique », qui suit le réglage du téléphone.',
      ],
    },
  ],
};

const STUDENT: Guide = {
  id: 'etudiant',
  label: 'Étudiants',
  title: 'Guide de l’étudiant',
  summary:
    'Former son équipe, remplir la fiche projet, réserver les rendez-vous avec les experts et suivre son programme.',
  icon: 'school-outline',
  roles: ['student'],
  topics: [
    {
      id: 'equipe-creer',
      title: 'Créer son équipe',
      intro: 'Possible tant que les inscriptions sont ouvertes : la date limite est rappelée sur la page « Accueil ».',
      steps: [
        'Ouvrez « Mon équipe ».',
        'Saisissez un « Nom de l’équipe », puis touchez « Créer l’équipe ».',
        'Touchez le bouton « Inviter » en bas à droite, saisissez l’adresse institutionnelle d’un camarade, puis « Envoyer l’invitation ». Recommencez pour chaque membre.',
      ],
      points: [
        'Chaque invité reçoit une notification et accepte depuis son application.',
        'Les invitations en attente s’affichent sous « Invitations envoyées » ; « Annuler » en retire une.',
        'Le bouton « ⋯ » en haut permet de renommer l’équipe. Chaque arrivée ou départ d’un membre est notifié à l’équipe.',
      ],
    },
    {
      id: 'equipe-rejoindre',
      title: 'Rejoindre une équipe',
      steps: [
        'Ouvrez « Mon équipe » : les invitations reçues apparaissent en premier. Elles s’affichent aussi sur l’Accueil, dans « Vos prochaines étapes ».',
        'Touchez « Accepter » pour rejoindre l’équipe, ou « Refuser ».',
      ],
      note: 'La composition est vérifiée quand vous acceptez : si l’équipe est déjà complète pour votre formation, l’application vous le dit.',
    },
    {
      id: 'equipe-conformite',
      title: 'Vérifier la composition',
      intro:
        'Le règlement fixe la taille de l’équipe et le nombre d’étudiants de chaque formation. Sous le nom de l’équipe, un message indique où vous en êtes :',
      points: [
        '« Composition conforme au règlement. » : tout est bon.',
        '« Équipe incomplète » : il manque des membres ; la liste dit lesquels.',
        '« Composition non conforme » : une règle n’est pas respectée, par exemple trop d’étudiants d’une même formation.',
        '« Places restantes » indique combien d’étudiants de chaque formation vous pouvez encore inviter.',
      ],
    },
    {
      id: 'equipe-quitter',
      title: 'Quitter son équipe',
      steps: [
        'Dans « Mon équipe », touchez « ⋯ » en haut, puis « Quitter l’équipe ». La confirmation indique ce que votre départ change pour l’équipe.',
        'Si vous êtes seul dans l’équipe, le choix devient « Supprimer l’équipe ».',
      ],
      note: 'Après la clôture des inscriptions, seule la coordination peut modifier les équipes. Les étudiants encore sans équipe sont alors affectés par la coordination et reçoivent une notification.',
    },
    {
      id: 'fiche-projet',
      title: 'Remplir la fiche projet',
      steps: [
        'Dans « Mon équipe », ouvrez l’onglet « Fiche projet », puis touchez « Modifier la fiche ». Sur l’Accueil, « Compléter » y mène directement.',
        'Renseignez le « Titre provisoire du projet », le « Besoin identifié » et la « Solution envisagée ».',
        'Ajoutez le « Lien du dépôt Moodle » quand il existe. Il doit commencer par https://.',
        'Touchez « Enregistrer ».',
      ],
      points: [
        'Tous les membres de l’équipe peuvent modifier la fiche, jusqu’à la date affichée sous la fiche.',
        'Votre encadrant et vos évaluateurs lisent cette fiche : gardez-la à jour.',
      ],
    },
    {
      id: 'rendez-vous',
      title: 'Réserver un rendez-vous avec un expert',
      intro:
        'Les experts TSP vous conseillent sur votre projet. Les réservations s’ouvrent quand la coordination le décide.',
      steps: [
        'Sur l’Accueil, touchez « Réserver » dans « Vos prochaines étapes », ou « Rendez-vous » en haut de l’Agenda. Sur ordinateur, « Rendez-vous experts » est aussi dans le menu.',
        'Choisissez le jour dans la bande du haut, puis un expert, ou gardez « Tous les experts ».',
        'Touchez « Réserver » sur un créneau, choisissez le sujet à aborder, puis « Confirmer la réservation ».',
        'Dans l’onglet « Nos rendez-vous », « Modifier le sujet » permet de préciser ce que vous voulez aborder.',
      ],
      points: [
        'Un membre réserve pour toute l’équipe. Premier arrivé, premier servi : un créneau réservé disparaît pour les autres équipes.',
        'Le nombre de rendez-vous à venir par équipe est limité ; le nombre restant est indiqué en haut de la page.',
        'Si un créneau ne peut pas être réservé, la raison s’affiche en dessous (trop tard, limite atteinte, conflit avec une autre activité…).',
      ],
      note: 'Pour annuler ou déplacer un rendez-vous, contactez l’expert : lui seul peut le modifier. Vous êtes prévenu de tout changement.',
    },
    {
      id: 'programme',
      title: 'Suivre son programme',
      points: [
        'Les ateliers, vos rendez-vous et vos passages devant les évaluateurs apparaissent dans « Agenda », avec l’horaire et la salle.',
        'Tout ajout, changement d’horaire ou de salle, ou annulation vous est notifié.',
        'Le Challenge comprend une évaluation pendant la semaine et un mini-jury final. Soyez à l’heure : une absence est notée par l’évaluateur.',
      ],
    },
    {
      id: 'conseils',
      title: 'Lire les conseils des évaluateurs',
      intro:
        'Après votre passage, les évaluateurs peuvent publier des conseils pour la suite du projet. Ils s’affichent dans « Mon équipe », onglet « Conseils ».',
      note: 'Les notes ne sont pas affichées dans l’application : la coordination communique les résultats.',
    },
  ],
};

const SUPERVISOR: Guide = {
  id: 'encadrant',
  label: 'Encadrants',
  title: 'Guide de l’encadrant',
  summary: 'Suivre les équipes que vous encadrez : composition, fiche projet, dépôt et conseils reçus.',
  icon: 'people-outline',
  roles: ['supervisor'],
  topics: [
    {
      id: 'mes-equipes',
      title: 'Voir ses équipes',
      steps: [
        'Ouvrez « Encadrement ». Chaque équipe affectée y figure, avec le titre du projet et son nombre de membres.',
        'Trois badges montrent d’un coup d’œil la composition, la fiche projet et l’état du dépôt Moodle : les mêmes mots que sur l’écran des étudiants.',
        'Touchez une équipe pour l’ouvrir.',
      ],
      note: 'Sur l’« Accueil », « Vos équipes » dit en clair ce qui reste à faire pour chaque équipe ; le chiffre orange compte les points à suivre.',
    },
    {
      id: 'fiche-equipe',
      title: 'Consulter une équipe',
      points: [
        'Onglet « Membres » : chaque étudiant avec sa formation. Le bouton enveloppe ouvre votre messagerie pour lui écrire ; « Écrire à toute l’équipe » écrit à tous les membres.',
        'Les points à corriger dans la composition, s’il y en a, sous les badges.',
        'Onglet « Fiche projet » : titre, besoin, solution et lien du dépôt Moodle.',
        'Onglet « Conseils » : les conseils publiés par les évaluateurs après chaque passage.',
      ],
      note: 'Cette page est en lecture seule. Pour changer un membre ou une information, contactez la coordination.',
    },
    {
      id: 'suivi',
      title: 'Accompagner ses équipes',
      points: [
        'Vérifiez que la fiche projet est remplie avant la date limite : vos équipes la modifient elles-mêmes.',
        'L’« Agenda » affiche les activités qui vous concernent ; les changements vous sont notifiés.',
        'Si vous êtes aussi évaluateur, la coordination est avertie quand elle vous affecte une équipe que vous encadrez.',
      ],
    },
  ],
};

const EVALUATOR: Guide = {
  id: 'evaluateur',
  label: 'Évaluateurs',
  title: 'Guide de l’évaluateur',
  summary: 'Noter les équipes pendant la semaine et au mini-jury final, puis valider ses évaluations.',
  icon: 'clipboard-outline',
  roles: ['evaluator'],
  topics: [
    {
      id: 'mes-evaluations',
      title: 'Voir ses évaluations',
      steps: [
        'Ouvrez « Évaluations ». L’onglet « À noter » liste vos passages jour par jour, avec l’horaire, l’équipe, l’étape (« Évaluation de la semaine » ou « Mini-jury final ») et le nombre d’étudiants. La salle figure à côté du jour.',
        'Chaque passage indique où vous en êtes : « À faire », « En cours » (brouillon enregistré) ou « Validée ».',
        'Touchez une équipe pour ouvrir sa grille.',
      ],
      note: 'Les jours de jury, l’« Accueil » affiche votre prochain passage avec un compte à rebours et le bouton « Ouvrir la grille ». Le menu ⋯ de la grille propose « Voir l’équipe ».',
    },
    {
      id: 'noter',
      title: 'Saisir les notes',
      steps: [
        'La grille a trois onglets : « Groupe », « Individuel » et « Remarques ». Chacun indique ce qui reste à noter.',
        'Onglet « Groupe » : une note par critère avec les boutons − et + (par pas de 0,25), ou en touchant une note rapide (8, 10, 12…). Vous pouvez aussi taper la note. « Non applicable » retire un critère facultatif.',
        'Onglet « Individuel » : un étudiant à la fois. La rangée de photos montre qui est fait (coche verte) ; touchez un prénom pour y aller. Activez « Absent » pour un étudiant qui n’est pas venu. « Suivant » passe à l’étudiant d’après.',
        'La note de groupe provisoire s’affiche en bas de l’écran ; la note de l’étape de chaque étudiant sous ses critères.',
        'Si toute l’équipe est absente : menu ⋯, « Déroulement du passage », « Équipe absente », puis « Enregistrer ». Si vous ne pouvez pas évaluer, prévenez la coordination : elle réaffecte le passage.',
      ],
      note: 'Les notes sont enregistrées sur l’appareil même sans réseau, puis synchronisées automatiquement. L’indication « Synchronisé » confirme qu’elles sont arrivées.',
    },
    {
      id: 'valider',
      title: 'Valider la grille',
      steps: [
        'Le bouton « Valider » en bas de l’écran s’active quand tout est rempli.',
        'Tant qu’il manque quelque chose, l’onglet « Remarques » le liste sous « À compléter avant validation ».',
        'Touchez « Valider » et confirmez : la grille est verrouillée et remplacée par un résumé (note de groupe, notes individuelles, absences, conseils).',
      ],
      note: 'Une évaluation validée ne peut plus être modifiée par l’évaluateur. En cas d’erreur, contactez la coordination : elle peut la rouvrir ou la corriger.',
    },
    {
      id: 'remarques',
      title: 'Remarques et conseils',
      points: [
        'Onglet « Remarques », « Conseils pour l’équipe » : écrivez un conseil pour la suite du projet, puis touchez « Publier le conseil ». L’équipe et son encadrant le lisent aussitôt dans l’application. « Supprimer » le retire.',
        '« Notes internes » : vos observations pour le jury et la coordination, que l’équipe ne voit pas. Touchez « Enregistrer les notes ».',
      ],
    },
  ],
};

const EXPERT: Guide = {
  id: 'expert',
  label: 'Experts TSP',
  title: 'Guide de l’expert TSP',
  summary: 'Publier ses disponibilités, voir les rendez-vous réservés par les équipes et les gérer.',
  icon: 'time-outline',
  roles: ['expert'],
  topics: [
    {
      id: 'creneaux-ajouter',
      title: 'Publier ses disponibilités',
      steps: [
        'Ouvrez « Mes créneaux » et touchez le bouton « Créneaux » en bas à droite (ou « Ajouter des créneaux » sur l’« Accueil »).',
        'Choisissez le jour parmi les jours du Challenge (« Autre » pour une autre date), puis l’heure de début (« De ») et de fin (« À »).',
        'Indiquez le « Lieu » : salle, bureau ou lien visio. Le dernier lieu utilisé est proposé.',
        'L’aperçu liste les créneaux qui seront créés ; leur durée est fixée par la coordination. Touchez « Créer … créneaux ».',
      ],
      note: 'Les créneaux qui existent déjà ou chevauchent un créneau existant sont ignorés : vous pouvez relancer sans risque de doublon.',
    },
    {
      id: 'creneaux-suivre',
      title: 'Suivre ses rendez-vous',
      points: [
        'La bande des jours en haut montre une journée à la fois, avec son nombre de créneaux. La case « Passés » garde l’historique.',
        'Chaque créneau affiche « Libre » ou le nom de l’équipe qui l’a réservé, avec le sujet qu’elle souhaite aborder.',
        'Les équipes réservent elles-mêmes, premier arrivé, premier servi. Vous êtes notifié à chaque réservation.',
      ],
    },
    {
      id: 'creneaux-modifier',
      title: 'Modifier ou annuler',
      points: [
        'Touchez un créneau pour ouvrir sa fiche.',
        'Créneau libre : « Changer le lieu » ou « Supprimer le créneau ». « Supprimer les libres », à côté du jour, efface tous les créneaux libres de la journée.',
        'Rendez-vous réservé : « Déplacer vers un autre créneau » (un de vos créneaux libres), « Changer le lieu » ou « Annuler le rendez-vous ». Indiquez un motif : il est communiqué à l’équipe.',
      ],
      note: 'Les équipes ne peuvent ni annuler ni déplacer un rendez-vous : elles vous contactent. Un créneau réservé n’est jamais supprimé sans annulation préalable.',
    },
  ],
};

const COORDINATION: Guide = {
  id: 'coordination',
  label: 'Coordination',
  title: 'Guide de la coordination',
  summary:
    'Pour les coordinateurs et les administrateurs : préparer l’édition, organiser les activités, suivre les équipes et publier les résultats.',
  icon: 'speedometer-outline',
  roles: ['coordinator', 'admin'],
  topics: [
    {
      id: 'parametres',
      title: 'Préparer l’édition',
      intro:
        '« Plus » › « Paramètres de l’édition » (sur ordinateur, dans le menu de gauche). Les onglets en haut de la page regroupent les règles ; la barre du bas indique ce qui a changé et « Enregistrer » le valide.',
      points: [
        '« Général » : nom, année, phase de l’édition, formations et domaines e-mail autorisés.',
        '« Calendrier » : dates clés (inscriptions, fiche projet, semaine du Challenge), règles des rendez-vous experts et délais des rappels.',
        '« Équipes » : taille minimum et maximum, nombre d’étudiants par formation, et ce qui se passe quand une adhésion dépasse un maximum.',
        '« Notation » : pondérations (semaine, mini-jury, individuel, groupe), critères, note maximale, prix et bonus, nombre de finalistes.',
        '« Suivi » : statuts du dépôt Moodle et leurs couleurs.',
      ],
      note: 'La phase pilote ce que chacun peut faire : inscriptions et équipes en « Inscriptions ouvertes », rendez-vous et évaluations ensuite. Elle se change aussi depuis le Pilotage, avec « Changer de phase ». Le changement est immédiat pour tous.',
    },
    {
      id: 'personnes',
      title: 'Inscrire les participants',
      intro: 'Seules les personnes inscrites peuvent créer un compte. « Plus » › « Personnes ».',
      steps: [
        'Touchez « ⋯ » en haut à droite, puis « Importer depuis Excel ». « Télécharger le modèle » donne le fichier à remplir.',
        'Remplissez une ligne par personne : Nom, Prénom, Adresse institutionnelle, Formation et, si besoin, Rôles (étudiant par défaut).',
        'Choisissez le fichier (Excel ou CSV) et vérifiez l’aperçu : nouvelles personnes, mises à jour et lignes à corriger.',
        'Laissez ou non « Envoyer un e-mail d’inscription aux nouvelles personnes », puis touchez « Importer » en bas de la page.',
      ],
      points: [
        'Pour une seule personne : « Ajouter ». Touchez une personne pour voir sa fiche ; le crayon modifie ses rôles, sa formation ou son équipe.',
        'Dans la fiche, désactivez « Accès autorisé » pour bloquer quelqu’un sans effacer son historique.',
        'Les filtres sous la recherche retrouvent les « Non activés », les « Sans équipe » et les accès retirés ; « Filtres » trie par rôle et par formation.',
      ],
      note: 'Un nouvel import conserve les équipes et les comptes déjà activés ; les rôles importés s’ajoutent aux rôles existants.',
    },
    {
      id: 'equipes',
      title: 'Gérer les équipes',
      points: [
        'Onglet « Équipes » : chaque ligne montre la composition, l’encadrant et la conformité. Les filtres isolent les équipes sans encadrant, à la fiche incomplète, incomplètes ou non conformes.',
        '« Créer » ajoute une équipe. Touchez une équipe : « Infos » pour l’encadrant, le dépôt Moodle, « Finaliste » et le prix (enregistrés dès le choix) ; « Membres » pour ajouter ou retirer un étudiant ; « Évaluations » et « Suivi » pour le reste.',
        '« ⋯ » sur la liste : « Répartir les encadrants » affecte un encadrant aux équipes qui n’en ont pas, en équilibrant la charge ; les équipes déjà encadrées ne changent pas. Sur une équipe, « ⋯ » la renomme ou la supprime.',
      ],
    },
    {
      id: 'affectation-auto',
      title: 'Affecter les étudiants sans équipe',
      steps: [
        'Touchez « À traiter » › « étudiants sans équipe » dans le Pilotage, ou « ⋯ » › « Affectation automatique » dans « Équipes ».',
        'Vérifiez les « Changements prévus » : seuls les étudiants sans équipe bougent, et les règles de composition sont respectées.',
        '« Nouveau tirage » propose une autre répartition. Dans « Options », activez « Placer tout le monde, même au-delà des maximums » s’il reste des étudiants non placés.',
        'Rien n’est enregistré avant de valider : touchez « Appliquer » en bas de la page. Les étudiants sont notifiés.',
      ],
    },
    {
      id: 'ateliers',
      title: 'Planifier les ateliers',
      steps: [
        '« Plus » › « Ateliers et planning », puis « Activité ».',
        'Renseignez le titre, le type, le début, la fin, la salle et la description.',
        'Choisissez le « Public » : tous, certaines formations, certaines équipes ou l’équipe pédagogique.',
        'Activez la feuille de présence pour faire l’appel, puis touchez « Enregistrer ».',
      ],
      note: 'Toute création, modification d’horaire ou de salle, ou suppression prévient les personnes concernées. Dans le formulaire, « ⋯ » › « Dupliquer » recopie une activité.',
    },
    {
      id: 'presences',
      title: 'Faire l’appel',
      steps: [
        '« Plus » › « Présences », onglet « À remplir ». Sur une activité du planning, le bouton « Présences » ouvre directement sa feuille.',
        'Pour chaque étudiant, touchez P (présent), R (retard), A (absent) ou E (excusé). « Tous présents » remplit la liste d’un coup.',
        'Touchez « Enregistrer » en bas de la page.',
      ],
      note: 'Les rendez-vous experts ont aussi une feuille. Le taux d’assiduité de chaque étudiant apparaît dans le Pilotage.',
    },
    {
      id: 'creneaux',
      title: 'Organiser les rendez-vous experts',
      points: [
        '« Plus » › « Créneaux & rendez-vous ». L’interrupteur « Réservations ouvertes » ouvre ou ferme les réservations aux équipes.',
        'Les experts publient leurs créneaux eux-mêmes ; « Créneaux » en bas de la page en ajoute pour l’expert choisi.',
        'L’onglet « À traiter » signale les rendez-vous qui chevauchent un atelier et les équipes sans aucun rendez-vous.',
        'Touchez un créneau pour le réserver pour une équipe, le déplacer, changer le lieu, l’annuler ou le supprimer ; l’équipe est prévenue.',
      ],
    },
    {
      id: 'evaluations',
      title: 'Affecter les évaluateurs',
      steps: [
        '« Plus » › « Évaluations », puis « Affecter ».',
        'Choisissez l’étape, les équipes et les évaluateurs (le nombre à côté d’un nom est sa charge actuelle).',
        'Indiquez l’horaire de la première équipe, les minutes entre deux équipes et la salle. La barre du bas résume les passages et le nombre d’évaluations créées.',
        'Touchez « Affecter ». Les évaluateurs sont notifiés.',
      ],
      points: [
        'Chaque équipe a sa carte : un évaluateur par étape, avec l’état de son évaluation. Touchez-le pour ouvrir la grille, replanifier ou le retirer ; « Ajouter » affecte un évaluateur de plus.',
        'Les filtres « À faire », « En retard », « Absences » et « Validées » isolent les évaluations à suivre.',
        'Une évaluation validée se rouvre (« Rouvrir ») ou se corrige (« Corriger ») depuis sa grille. Un motif est demandé et enregistré dans le « Journal d’audit ».',
      ],
    },
    {
      id: 'resultats',
      title: 'Calculer et publier les résultats',
      steps: [
        '« Plus » › « Résultats » : les notes se calculent en direct à partir des évaluations validées. Le filtre « Incomplets » montre les étudiants dont il manque des notes.',
        'Réglez les points signalés, puis touchez « Publier » dans la carte en haut de la page.',
        'Onglet « Classement et prix » : « Marquer les … premières finalistes », puis « + Prix » sur une équipe pour attribuer un prix. Le bonus s’ajoute à la note de chaque membre.',
        'Exportez les résultats en Excel ou en PDF avec le bouton de téléchargement en haut de la page.',
      ],
      note: 'Le calcul en direct n’est visible que par la coordination. Si les notes changent après publication, la carte indique les changements non publiés.',
    },
    {
      id: 'diffusion',
      title: 'Envoyer un message',
      steps: [
        '« Plus » › « Diffusion ». Depuis « À traiter », les comptes non activés sont déjà choisis.',
        'Choisissez les destinataires sous « À qui » ; « Affiner » limite à certaines formations ou équipes. « voir la liste » affiche les noms.',
        'Saisissez le titre et le texte, choisissez la page ouverte au toucher, vérifiez l’« Aperçu », puis touchez « Envoyer ».',
      ],
      note: 'Le message apparaît tout de suite dans Messages. Il part aussi en notification sur les téléphones et par e-mail dans les minutes qui suivent.',
    },
    {
      id: 'suivi',
      title: 'Suivre l’avancement',
      points: [
        '« Pilotage » : la phase et la prochaine échéance, puis « À traiter » (ce qui demande une action, chaque ligne mène à la bonne page) et les indicateurs de l’édition. « Détails » plus bas : équipes, rendez-vous, assiduité, évaluations et notes. Le bouton de téléchargement exporte en Excel et en PDF.',
        '« Exports » : « Export complet » produit un classeur Excel ; chaque liste s’exporte aussi seule, en Excel ou en PDF.',
        '« Journal d’audit » : qui a modifié quoi et quand, jour par jour, avec le motif des corrections de notes. Touchez une ligne pour voir le détail.',
      ],
    },
    {
      id: 'administration',
      title: 'Réservé aux administrateurs',
      points: [
        '« Éditions » : « Nouvelle édition » crée l’édition suivante (en reprenant l’équipe pédagogique si besoin). « ⋯ » sur une édition la rend active, l’affiche ou l’archive. Le sélecteur en haut de « Plus » (sur ordinateur, en haut du menu) permet de consulter une autre édition.',
        '« Administrateurs » : ajouter ou retirer un administrateur. Ils ont tous les droits sur toutes les éditions.',
        '« Erreurs signalées » : les incidents techniques rencontrés par les utilisateurs, regroupés par problème. Touchez-en un pour copier le détail ou le « Marquer comme réglée ».',
      ],
    },
  ],
};

const QUESTIONS: Guide = {
  id: 'questions',
  label: 'Questions fréquentes',
  title: 'Questions fréquentes',
  summary: 'Les problèmes les plus courants et comment les régler.',
  icon: 'help-circle-outline',
  roles: [],
  topics: [
    {
      id: 'acces-refuse',
      title: '« Accès non autorisé » après la connexion',
      intro:
        'L’adresse utilisée n’est pas inscrite à l’édition en cours, ou son accès a été désactivé. Vérifiez que vous utilisez votre adresse institutionnelle, puis touchez « Réessayer ». Si le problème persiste, contactez la coordination.',
    },
    {
      id: 'lien-verification',
      title: 'Je ne reçois pas le lien de vérification',
      points: [
        'Regardez dans les indésirables, puis touchez « Renvoyer le lien ».',
        'Si votre adresse est une adresse Google, comme celles de SESAME, le bouton Google sous le message suffit à la confirmer.',
      ],
    },
    {
      id: 'google-huawei',
      title: 'Le bouton Google ne marche pas sur mon téléphone',
      intro:
        'Certains téléphones, notamment Huawei récents, n’ont pas les services Google. Connectez-vous avec votre adresse et un mot de passe : si vous n’en avez pas encore, touchez « Mot de passe oublié ? » pour en choisir un.',
    },
    {
      id: 'pas-de-notification',
      title: 'Je ne reçois pas les notifications',
      points: [
        'Vérifiez dans « Moi » (votre avatar en haut à droite) que les notifications sont activées.',
        'Si vous les avez refusées, autorisez-les dans les réglages du téléphone ou du navigateur pour le site du Challenge.',
        'Sur iPhone, installez d’abord l’application sur l’écran d’accueil.',
        'Même sans notification, tous les messages restent dans « Messages ».',
      ],
    },
    {
      id: 'nouvelle-version',
      title: '« Nouvelle version disponible »',
      points: [
        'Sur le site : enregistrez ce que vous êtes en train de saisir, puis touchez « Recharger ».',
        'Dans l’application Android : touchez « Télécharger », puis installez le fichier. Elle se met à jour sans perdre votre connexion.',
      ],
    },
    {
      id: 'erreur',
      title: '« Une erreur inattendue est survenue »',
      intro:
        'Réessayez dans quelques instants. Si l’erreur revient, notez le code affiché dans le message et transmettez-le à la coordination : l’erreur lui est déjà signalée automatiquement, le code l’aide à la retrouver.',
    },
    {
      id: 'contact',
      title: 'Qui contacter ?',
      points: [
        'Une question sur votre équipe, votre inscription ou le planning : la coordination du Challenge.',
        'Un rendez-vous à annuler ou à déplacer : l’expert concerné.',
        'Une note à corriger : la coordination, qui seule peut modifier une évaluation validée.',
      ],
    },
  ],
};

/** French spacing: « … », : ; ? ! never start a line, « never ends one. */
export function typeset(text: string): string {
  return text
    .replace(/« /g, '«\u00a0')
    .replace(/ »/g, '\u00a0»')
    .replace(/ ([:;?!])/g, '\u202f$1');
}

function typesetGuide(g: Guide): Guide {
  const t = (s: string | undefined) => (s === undefined ? undefined : typeset(s));
  return {
    ...g,
    title: typeset(g.title),
    summary: typeset(g.summary),
    topics: g.topics.map((topic) => ({
      ...topic,
      title: typeset(topic.title),
      intro: t(topic.intro),
      note: t(topic.note),
      steps: topic.steps?.map(typeset),
      points: topic.points?.map(typeset),
    })),
  };
}

export const GUIDES: readonly Guide[] = [
  FIRST_STEPS,
  STUDENT,
  SUPERVISOR,
  EVALUATOR,
  EXPERT,
  COORDINATION,
  QUESTIONS,
].map(typesetGuide);

/** Guide opened first for someone with these roles: their main role, else « Premiers pas ». */
export function defaultGuide(roles: readonly AppRole[]): GuideId {
  for (const role of ['admin', 'coordinator', 'evaluator', 'expert', 'supervisor', 'student'] as const) {
    if (roles.includes(role)) return GUIDES.find((g) => g.roles.includes(role))!.id;
  }
  return 'debut';
}

export function isGuideId(value: unknown): value is GuideId {
  return GUIDES.some((g) => g.id === value);
}
