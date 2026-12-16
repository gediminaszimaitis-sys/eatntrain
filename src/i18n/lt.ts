export const lt = {
  app: { name: 'EATnTRAIN' },
  tabs: {
    day: 'Diena',
    log: 'Registruoti',
    foods: 'Produktai',
    trends: 'Tendencijos',
    settings: 'Nustatymai',
  },
  screens: {
    day: { title: 'Diena', emptyTitle: 'Šiandien dar nieko neįrašyta', emptyHint: 'Čia matysite kalorijas, makroelementus ir dienos valgius.' },
    log: { title: 'Registruoti', emptyTitle: 'Dar nieko neregistruota', emptyHint: 'Čia ieškosite produktų ir registruosite valgį.' },
    foods: { title: 'Produktai', emptyTitle: 'Produktų dar nėra', emptyHint: 'Čia bus jūsų produktai ir receptai.' },
    trends: { title: 'Tendencijos', emptyTitle: 'Dar nėra duomenų', emptyHint: 'Čia matysite svorio ir kalorijų pokytį.' },
    settings: { title: 'Nustatymai', emptyTitle: 'Nustatymų dar nėra', emptyHint: 'Čia bus tikslai ir paskyra.' },
  },
  states: {
    loading: 'Kraunama…',
    errorTitle: 'Kažkas nepavyko',
    errorHint: 'Pabandykite dar kartą.',
    retry: 'Bandyti dar kartą',
  },
} as const;
