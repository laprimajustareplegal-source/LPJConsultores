/* Ruta de la Academia LPJ para aliados: cinco niveles alineados con la certificación de idoneidad
   (contrato de seguro, ramos, riesgos, SARLAFT y consumidor financiero) más lo comercial.
   El servidor del chat tiene la misma lista en lib/academia.js: si cambia aquí, cambia allá. */
window.LPJ_ACADEMIA = [
  { nivel: 1, nombre: 'Fundamentos', insignia: 'Fundamentos del seguro', semanas: 'Semana 1',
    lecciones: [
      ['n1-contrato', 'El contrato de seguro y sus partes'],
      ['n1-declaracion', 'Declaración del riesgo y reticencia'],
      ['n1-prima', 'Prima, tasa, deducible e IVA'],
      ['n1-siniestro', 'Siniestro, reclamación y prescripción'],
      ['n1-caratula', 'Cómo leer una póliza']
    ] },
  { nivel: 2, nombre: 'Seguros para personas', insignia: 'Seguros personales', semanas: 'Semanas 2 y 3',
    lecciones: [
      ['n2-autos', 'Autos y SOAT'],
      ['n2-hogar', 'Hogar y arrendamiento'],
      ['n2-vida', 'Vida y accidentes personales'],
      ['n2-salud', 'Salud y medicina prepagada'],
      ['n2-cumplimiento', 'Cumplimiento para particulares'],
      ['n2-simulacro', 'Simulacro de venta a una familia']
    ] },
  { nivel: 3, nombre: 'Seguros para empresas', insignia: 'Seguros empresariales', semanas: 'Semanas 4 a 6',
    lecciones: [
      ['n3-riesgos', 'Diagnóstico y administración de riesgos'],
      ['n3-pyme', 'PYME y multirriesgo'],
      ['n3-rc', 'Responsabilidad civil'],
      ['n3-cumplimiento-estatal', 'Cumplimiento para contratos estatales'],
      ['n3-transporte', 'Transporte de mercancías'],
      ['n3-colectivos', 'Vida grupo y salud colectiva'],
      ['n3-dyo-ciber', 'D&O y ciberseguridad'],
      ['n3-copropiedades', 'Copropiedades'],
      ['n3-simulacro', 'Simulacro de diagnóstico a una empresa']
    ] },
  { nivel: 4, nombre: 'Cumplimiento y servicio', insignia: 'Idoneidad y servicio', semanas: 'Semana 7',
    lecciones: [
      ['n4-sarlaft', 'SARLAFT en la intermediación'],
      ['n4-consumidor', 'Protección al consumidor financiero'],
      ['n4-etica', 'Ética del asesor'],
      ['n4-idoneidad', 'Simulacro del examen de idoneidad']
    ] },
  { nivel: 5, nombre: 'Asesor experto', insignia: 'Asesor experto LPJ', semanas: 'Continuo',
    lecciones: [
      ['n5-consultiva', 'Venta consultiva'],
      ['n5-objeciones', 'Manejo de objeciones'],
      ['n5-propuesta', 'Presentar una propuesta como un corredor grande'],
      ['n5-negociar', 'Negociar con las aseguradoras'],
      ['n5-renovaciones', 'Renovaciones y venta cruzada'],
      ['n5-siniestros', 'Acompañar un siniestro grande'],
      ['n5-simulacro', 'Simulacro de cierre con un cliente difícil']
    ] }
];
