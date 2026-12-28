import { blank, type Resume } from '../shared/resume.ts'

const samples: Record<Resume['template'], Resume> = {
  Editorial: {
    ...blank(),
    template: 'Editorial',
    name: 'Nadia Brooks',
    role: 'Principal Product Communications Manager',
    contact:
      'Chicago, IL | nadia.brooks@example.com | nadiabrooks.example.com | linkedin.com/in/nadia-brooks-example',
    summary:
      'Product communications leader with 8 years launching B2B developer platforms, API ecosystems, and enterprise software. Translates complex engineering roadmaps into clear customer narratives, documentation, and executive positioning.',
    experience: [
      {
        title: 'Principal Product Communications Manager',
        subtitle: 'Cleargrid Systems · Chicago, IL',
        dates: '2023 – Present',
        details:
          'Directed launch messaging across 14 quarterly releases by aligning product, engineering, and sales leads, raising enterprise demo requests 34%.\nBuilt an API changelog and migration guide program with docs engineers, cutting post-release support tickets by 29% across 6,000 teams.\nAuthored executive keynotes and customer case studies for annual user conferences, generating 4,200 qualified pipeline leads.',
      },
      {
        title: 'Senior Product Marketing Writer',
        subtitle: 'Harborline Cloud · Evanston, IL',
        dates: '2020 – 2023',
        details:
          'Rewrote onboarding emails and in-product empty states using cohort funnel analysis, lifting 30-day workspace activation from 48% to 66%.\nPartnered with security architects to publish compliance whitepapers, shortening average enterprise procurement reviews by 18 days.',
      },
      {
        title: 'Technical Communications Specialist',
        subtitle: 'Quarry Analytics · Chicago, IL',
        dates: '2018 – 2020',
        details:
          'Standardized voice, terminology, and screenshot guidelines across 90 help-center articles, improving self-service resolution by 24%.\nCoordinated beta feedback newsletters for 1,200 analytics admins and synthesized recurring workflow gaps for sprint planning.',
      },
    ],
    projects: [
      {
        title: 'Launch Narrative Playbook',
        subtitle: 'Markdown · Notion · Figma',
        dates: '2024 – Present',
        link: 'https://launch-playbook.example.org',
        details:
          'Published an open messaging framework covering tiering, FAQ templates, and customer-readiness checklists used by 380 product teams.\nStandardized cross-functional review gates that trimmed pre-launch approval cycles from four weeks to nine business days.',
      },
      {
        title: 'Accessible Microcopy Guide',
        subtitle: 'HTML · CSS · Vale',
        dates: '2022',
        link: 'https://microcopy-guide.example.org',
        details:
          'Created plain-language error-message patterns validated in screen-reader tests, cutting form-abandonment errors by 19%.',
      },
    ],
    education: [
      {
        title: 'B.A. in Journalism and Computer Science',
        subtitle: 'Northwestern University · Evanston, IL',
        dates: '2014 – 2018',
        details: 'Graduated cum laude; editor for the campus science and technology desk.',
      },
    ],
    skills:
      'Strategy: Launch messaging, developer communications, competitive positioning, executive writing\nTools: Notion, Figma, Markdown, Vale, Amplitude, Salesforce, HubSpot\nResearch: Customer interviews, message testing, funnel diagnostics, content audits',
    credentials:
      'Pragmatic Institute Certified (PMC-III), 2022\nGoogle Technical Writing Fellowship Mentor, 2024',
  },

  Modern: {
    titles: { projects: 'Operations initiatives' },
    ...blank(),
    template: 'Modern',
    name: 'Vikram Nair',
    role: 'Senior Technical Program Manager',
    contact:
      'Bengaluru, India | vikram.nair@example.com | vikramnair.example.com | linkedin.com/in/vikram-nair-example',
    summary:
      'Technical program manager with 7 years leading cloud infrastructure migrations, reliability initiatives, and platform operations across distributed teams. Aligns engineering execution with SLA targets, unit cost discipline, and predictable quarterly delivery.',
    experience: [
      {
        title: 'Senior Technical Program Manager',
        subtitle: 'Kaveri Cloud Technologies · Bengaluru',
        dates: '2023 – Present',
        details:
          'Orchestrated a multi-region Kubernetes migration across 42 microservices using phased canary cutovers, maintaining 99.98% uptime and saving $1.4M annually.\nInstituted weekly readiness reviews and automated risk dashboards across six platform squads, raising on-time milestone completion from 71% to 93%.\nCoordinated incident-response drills with SRE leads, trimming mean time to recovery for severity-one outages from 58 minutes to 22 minutes.',
      },
      {
        title: 'Technical Program Manager',
        subtitle: 'Deccan Pay Systems · Bengaluru',
        dates: '2020 – 2023',
        details:
          'Delivered real-time UPI reconciliation pipelines across three banking partners, reducing daily settlement exceptions by 64%.\nIntroduced quarterly capacity forecasting tied to traffic telemetry, preventing peak-sale outages during 3x transaction surges.',
      },
      {
        title: 'Operations Systems Analyst',
        subtitle: 'Meridian Logistics Tech · Hyderabad',
        dates: '2019 – 2020',
        details:
          'Automated SLA breach alerts using SQL and Python scripts across 180 fulfillment hubs, cutting manual escalation effort by 14 hours weekly.',
      },
    ],
    projects: [
      {
        title: 'Release Readiness Tracker',
        subtitle: 'TypeScript · PostgreSQL · Grafana',
        dates: '2024',
        details:
          'Built an internal scorecard aggregating CI health, load-test signoffs, and rollback plans across 35 production services.\nAdopted by 9 engineering managers, cutting release-day blocker surprises by 47% over two quarters.',
      },
      {
        title: 'Cloud FinOps Playbook',
        subtitle: 'AWS Cost Explorer · Terraform · SQL',
        dates: '2023',
        details:
          'Documented rightsizing policies and idle-resource alerts that reclaimed 21% of non-production compute spend.',
      },
    ],
    education: [
      {
        title: 'B.E. in Electronics and Communication Engineering',
        subtitle: 'PES University · Bengaluru',
        dates: '2015 – 2019',
        details: 'First Class with Distinction; Operations Lead, Campus Robotics Club.',
      },
    ],
    skills:
      'Delivery: Cloud migrations, SRE operations, risk management, capacity planning, FinOps\nPlatforms: Kubernetes, AWS, Terraform, Datadog, Grafana, PostgreSQL\nTools: Jira, Linear, Confluence, SQL, Python, Looker',
    credentials:
      'Project Management Professional (PMP), PMI, 2022\nAWS Certified Cloud Practitioner, 2021',
  },

  Classic: {
    titles: { projects: 'Selected engagement' },
    ...blank(),
    template: 'Classic',
    name: 'Hannah Gallagher',
    role: 'Management Consulting Engagement Manager',
    contact:
      'Boston, MA | hannah.gallagher@example.com | hannahgallagher.example.com | linkedin.com/in/hannah-gallagher-example',
    summary:
      'Engagement manager with 8 years advising industrial, logistics, and healthcare executives on margin improvement, procurement, and post-merger integration. Combines structured financial modeling with pragmatic operating-model redesign.',
    experience: [
      {
        title: 'Engagement Manager',
        subtitle: 'Alderbrook Strategy Partners · Boston, MA',
        dates: '2023 – Present',
        details:
          'Led a six-consultant turnaround for a $620M medical distributor using SKU profitability analysis, lifting gross margin by 290 bps within two quarters.\nManaged integration workstreams for two regional acquisitions, capturing $18.5M in annualized procurement and freight synergies ahead of target.\nFacilitated weekly steering-committee reviews with C-suite sponsors to accelerate pricing decisions across 11 North American regions.',
      },
      {
        title: 'Senior Associate',
        subtitle: 'Alderbrook Strategy Partners · Boston, MA',
        dates: '2020 – 2023',
        details:
          'Redesigned nurse-staffing and supply replenishment models for a four-hospital network, reducing overtime spend by $6.2M annually.\nBuilt bottoms-up commercial due-diligence models across seven private-equity buyouts totaling $1.8B in enterprise value.',
      },
      {
        title: 'Business Analyst',
        subtitle: 'Beacon Point Advisory · New York, NY',
        dates: '2016 – 2018',
        details:
          'Benchmarked SG&A ratios across 28 mid-market manufacturers, identifying $9.4M in vendor-consolidation opportunities.\nStandardized monthly KPI reporting packs for client CFOs, shortening board-prep cycles by three business days.',
      },
    ],
    projects: [
      {
        title: 'Regional Freight Benchmark',
        subtitle: 'Excel · Tableau · SQL',
        dates: '2024',
        details:
          'Compiled carrier lane-rate benchmarks across 140 mid-sized shippers to guide contract renewals and fuel-surcharge negotiations.\nHelped participating operations leaders reduce spot-market spend from 22% to 11% within six months.',
      },
    ],
    education: [
      {
        title: 'MBA, Operations and Corporate Strategy',
        subtitle: 'MIT Sloan School of Management · Cambridge, MA',
        dates: '2018 – 2020',
        details: 'Co-president, Operations Management Club.',
      },
      {
        title: 'B.A. in Economics, Minor in Statistics',
        subtitle: 'Boston College · Chestnut Hill, MA',
        dates: '2012 – 2016',
        details: 'Magna cum laude; Honors thesis on hospital supply-chain resilience.',
      },
    ],
    skills:
      'Advisory: Post-merger integration, commercial due diligence, pricing strategy, SG&A transformation\nAnalytics: Financial modeling, SQL, Excel, Tableau, Python, PowerPoint\nDomains: Healthcare delivery, industrial distribution, freight logistics',
    credentials:
      'Lean Six Sigma Black Belt, ASQ, 2023\nPro Bono Advisor, Greater Boston Food Bank Logistics Board, 2024',
  },

  Campus: {
    ...blank(),
    template: 'Campus',
    name: 'Rohan Kulkarni',
    role: 'Final-Year Computer Science Student',
    contact:
      'Pune, India | rohan.kulkarni@example.com | rohankulkarni.example.com | linkedin.com/in/rohan-kulkarni-example',
    summary: '',
    education: [
      {
        title: 'B.Tech in Computer Engineering',
        subtitle: 'Pune Institute of Computer Technology · Pune',
        dates: '2023 – May 2027',
        details:
          'CGPA: 9.1 / 10.0 · Coursework: Data Structures, Operating Systems, Databases, Computer Networks, Machine Learning.',
      },
    ],
    skills:
      'Languages: Python, TypeScript, Java, C++, SQL\nFrameworks: React, Node.js, FastAPI, Tailwind CSS, scikit-learn\nTools: PostgreSQL, Docker, Git, Linux, GitHub Actions, Postman',
    projects: [
      {
        title: 'Pune Transit Delay Explorer',
        subtitle: 'Python · FastAPI · PostgreSQL · React',
        dates: '2026',
        link: 'https://transit-explorer.example.org',
        details:
          'Ingested 1.2M public bus GPS pings into PostGIS and indexed corridor delay queries, cutting map API latency from 1.9s to 180ms.\nBuilt route reliability heatmaps used by 420 student commuters during semester pilot testing.',
      },
      {
        title: 'Exam Seating Allocator',
        subtitle: 'Java · Spring Boot · SQLite',
        dates: '2025',
        link: 'https://exam-allocator.example.org',
        details:
          'Automated constraint-based room scheduling across 1,800 students and 46 halls, reducing administrative prep time from three days to 15 minutes.\nAdded PDF roster exports and conflict-check alerts verified by department coordinators across two exam cycles.',
      },
      {
        title: 'Air Quality Alert Bot',
        subtitle: 'Python · Pandas · GitHub Actions',
        dates: '2025',
        link: 'https://aqi-alerts.example.org',
        details:
          'Scheduled hourly CPCB station scraping with anomaly thresholds to notify 190 campus subscribers before high-PM2.5 spikes.',
      },
    ],
    experience: [
      {
        title: 'Software Engineering Intern',
        subtitle: 'Sahyadri Labs · Pune',
        dates: 'May 2026 – Jul 2026',
        details:
          'Refactored CSV import endpoints with streaming validation in Node.js, cutting peak memory usage by 52% on 200 MB uploads.\nWrote 38 Jest integration tests covering auth and pagination edge cases, raising module coverage from 54% to 88%.',
      },
      {
        title: 'Undergraduate Teaching Assistant, DBMS',
        subtitle: 'Pune Institute of Computer Technology · Pune',
        dates: 'Aug 2025 – Apr 2026',
        details:
          'Led weekly SQL indexing and normalization labs for 65 sophomores, lifting average practical exam scores by 11%.\nReviewed schema-design assignments and held office hours helping students debug query plans and transaction locks.',
      },
    ],
    credentials:
      'Finalist, Smart India Hackathon (Civic Mobility Track), 2025\nAWS Academy Cloud Foundations, 2025',
  },

  Blueprint: {
    ...blank(),
    template: 'Blueprint',
    name: 'David Okafor',
    role: 'Senior Backend Software Engineer',
    contact:
      'Seattle, WA | david.okafor@example.com | davidokafor.example.com | linkedin.com/in/david-okafor-example',
    summary:
      'Backend engineer with 6 years building high-throughput Go and Rust services, event-driven billing pipelines, and reliable PostgreSQL storage. Focused on predictable tail latency, safe deployments, and observable distributed systems.',
    skills:
      'Languages: Go, Rust, Python, SQL, TypeScript\nSystems: gRPC, Kafka, PostgreSQL, Redis, Docker, Kubernetes, Terraform\nObservability: OpenTelemetry, Prometheus, Grafana, Jaeger, pprof\nCloud: AWS (EKS, RDS, SQS, S3), GitHub Actions, Linux',
    experience: [
      {
        title: 'Senior Backend Engineer',
        subtitle: 'Northwind Billing · Seattle, WA',
        dates: '2023 – Present',
        details:
          'Designed an idempotent usage-metering pipeline in Go and Kafka processing 85K events/sec, eliminating duplicate invoice charges across 12,000 accounts.\nRewrote hot PostgreSQL ledger queries with partial covering indexes and batching, cutting p99 API latency from 410ms to 68ms.\nLed zero-downtime shard rebalancing across six RDS clusters during peak billing cycles while sustaining 99.99% write availability.',
      },
      {
        title: 'Backend Software Engineer',
        subtitle: 'Cascade Telemetry · Seattle, WA',
        dates: '2021 – 2023',
        details:
          'Built a Rust log-ingestion worker with backpressure queues and zstd compression, lowering AWS storage and egress costs by 37%.\nStandardized OpenTelemetry tracing across 19 gRPC services, reducing average cross-service incident triage time from 45 minutes to 14 minutes.',
      },
      {
        title: 'Software Engineer',
        subtitle: 'Soundline Commerce · Bellevue, WA',
        dates: '2020 – 2021',
        details:
          'Implemented Redis-backed rate limiting and token-bucket middleware for checkout APIs, blocking credential-stuffing spikes with under 2ms overhead.',
      },
    ],
    projects: [
      {
        title: 'pg-drift-check',
        subtitle: 'Go · PostgreSQL · GitHub Actions',
        dates: '2024 – Present',
        link: 'https://pg-drift-check.example.org',
        details:
          'Created an open-source CLI comparing staging and production schema catalogs in CI, catching destructive migrations before deploy.\nAdopted by 140+ teams with 900 stars and automated Docker release artifacts.',
      },
      {
        title: 'raft-kv-lab',
        subtitle: 'Rust · Tokio · gRPC',
        dates: '2023',
        link: 'https://raft-kv-lab.example.org',
        details:
          'Implemented leader election, log replication, and snapshot recovery with chaos-network fault tests verifying linearizable reads.',
      },
    ],
    education: [
      {
        title: 'B.S. in Computer Science',
        subtitle: 'University of Washington · Seattle, WA',
        dates: '2016 – 2020',
        details: 'Coursework: Distributed Systems, Database Internals, Operating Systems, Compilers.',
      },
    ],
    credentials:
      'AWS Certified Solutions Architect – Associate, 2023\nCertified Kubernetes Application Developer (CKAD), 2022',
  },

  Studio: {
    ...blank(),
    template: 'Studio',
    name: 'Meera Subramanian',
    role: 'Senior Brand & Graphic Designer',
    contact:
      'Mumbai, India | meera.subramanian@example.com | meerasubramanian.example.com | linkedin.com/in/meera-subramanian-example',
    summary:
      'Brand designer with 6 years building visual identities, custom typography, and print-to-digital design systems for consumer, publishing, and cultural organizations. Balances expressive craft with scalable production standards.',
    projects: [
      {
        title: 'Malabar Roast Co. Rebrand',
        subtitle: 'Illustrator · InDesign · Blender',
        dates: '2025',
        link: 'https://malabar-rebrand.example.org',
        details:
          'Redesigned logo, 14 single-origin coffee tins, and retail signage using custom display lettering, lifting boutique shelf sell-through by 31%.\nDelivered print-ready dielines and Pantone specifications that reduced packaging press defects across three vendors.',
      },
      {
        title: 'Kala Utsav Festival System',
        subtitle: 'After Effects · Illustrator · Figma',
        dates: '2024',
        link: 'https://kala-utsav.example.org',
        details:
          'Created a modular poster, wayfinding, and motion identity spanning 60 performances across five city venues and 28,000 attendees.\nPackaged editable Figma and template kits so volunteers produced daily schedules in under 10 minutes.',
      },
      {
        title: 'Nila Grotesk Specimen',
        subtitle: 'Glyphs · InDesign · HTML/CSS',
        dates: '2023',
        link: 'https://nila-grotesk.example.org',
        details:
          'Designed a two-weight Latin display typeface and interactive specimen site downloaded by 3,400 independent designers.',
      },
    ],
    experience: [
      {
        title: 'Senior Brand Designer',
        subtitle: 'Monsoon Design House · Mumbai',
        dates: '2023 – Present',
        details:
          'Directed visual identity systems for 11 consumer and cultural clients, managing photographers, illustrators, and print vendors end to end.\nEstablished reusable brand-book templates in Figma and InDesign, trimming final handoff turnaround by 30%.',
      },
      {
        title: 'Graphic Designer',
        subtitle: 'Paperfold Studio · Mumbai',
        dates: '2021 – 2023',
        details:
          'Produced editorial layouts, exhibition catalogues, and campaign collateral for architecture firms and indie publishers.\nStreamlined pre-press color checks across CMYK offset runs, cutting costly reprint revisions by 40%.',
      },
      {
        title: 'Junior Designer',
        subtitle: 'Canvas & Ink · Chennai',
        dates: '2020 – 2021',
        details:
          'Designed social launch kits, packaging sleeves, and pitch decks for six direct-to-consumer startups.',
      },
    ],
    skills:
      'Disciplines: Brand identity, packaging design, editorial typography, art direction, wayfinding\nSoftware: Illustrator, InDesign, Photoshop, Figma, Glyphs, After Effects, Blender\nProduction: Pre-press CMYK, Pantone calibration, dieline proofing, motion guidelines',
    education: [
      {
        title: 'B.Des in Visual Communication',
        subtitle: 'IDC School of Design, IIT Bombay · Mumbai',
        dates: '2016 – 2020',
        details: 'Senior thesis on bilingual signage legibility in suburban transit hubs.',
      },
    ],
    credentials:
      'Kyoorius Design Awards – Blue Elephant Finalist (Packaging), 2025\nType@Cooper Condensed Workshop, 2023',
  },

  Executive: {
    ...blank(),
    template: 'Executive',
    titles: { projects: 'Strategic initiatives', custom1: 'Board service' },
    order: ['summary', 'experience', 'projects', 'custom1', 'education', 'skills', 'credentials'],
    name: 'Thomas Whitaker',
    role: 'Vice President of Operations',
    contact:
      'Austin, TX | thomas.whitaker@example.com | thomaswhitaker.example.com | linkedin.com/in/thomas-whitaker-example',
    summary:
      'Manufacturing executive with 14 years in plant operations and global sourcing. Leads four plants in the US and Mexico with $460M in annual revenue.',
    experience: [
      {
        title: 'Vice President of Operations',
        subtitle: 'Brazos Industrial Group · Austin, TX',
        dates: '2021 – Present',
        details:
          'Led a workforce of 1,100 and increased EBITDA margin from 14.2% to 19.6% over three years.\nUnified inventory and scheduling in SAP S/4HANA, freeing $24M in working capital and delivering 98.4% of orders on time and in full.\nRebuilt EHS governance and predictive maintenance standards, cutting recordable incident rates by 54% and unplanned downtime by 31%.',
      },
      {
        title: 'Senior Director, Global Supply Chain',
        subtitle: 'Redwood Medical Devices · Dallas, TX',
        dates: '2016 – 2021',
        details:
          'Dual-sourced 68 critical subassemblies across North America and Asia, avoiding $16M in tariff exposure and eliminating single-point stockouts.\nNegotiated multi-year freight and resin contracts across 40 tier-one suppliers, reducing total landed material cost by 11.4%.',
      },
      {
        title: 'Plant Operations Manager',
        subtitle: 'Heartland Precision Systems · Fort Worth, TX',
        dates: '2012 – 2016',
        details:
          'Introduced lean cellular manufacturing and daily tier boards across three shifts, increasing throughput per labor hour by 27%.',
      },
    ],
    projects: [
      {
        title: 'Regional Reshoring Playbook',
        subtitle: 'Supplier development',
        dates: '2024',
        details:
          'Published a capital-allocation framework comparing total landed cost, tariff risk, and lead-time volatility for manufacturing peers.\nAdopted as briefing material by two mid-market industry councils representing 85 regional suppliers.',
      },
    ],
    education: [
      {
        title: 'MBA, Operations & Finance',
        subtitle: 'University of Texas McCombs School of Business · Austin, TX',
        dates: '2010 – 2012',
        details: 'Dean’s Honor List; Fellow, Supply Chain Management Center.',
      },
      {
        title: 'B.S. in Industrial Engineering',
        subtitle: 'Texas A&M University · College Station, TX',
        dates: '2004 – 2008',
        details: 'Magna cum laude.',
      },
    ],
    skills:
      'Leadership: P&L ownership, multi-site operations, board reporting, M&A integration, talent scaling\nOperations: Lean manufacturing, S&OP, global sourcing, ISO 13485, EHS governance\nSystems: SAP S/4HANA, Oracle NetSuite, Power BI, Kinaxis RapidResponse',
    credentials: 'APICS Certified Supply Chain Professional (CSCP), 2019',
    custom1: [
      {
        title: 'Board Member',
        subtitle: 'Texas Manufacturing Association',
        dates: '2023 – Present',
        details:
          'Review workforce training proposals and advise the association on supplier development grants.',
      },
    ],
  },

  Research: {
    ...blank(),
    template: 'Research',
    name: 'Ananya Deshmukh',
    role: 'Postdoctoral Fellow in Computational Biology',
    contact:
      'Hyderabad, India | ananya.deshmukh@example.com | ananyadeshmukh.example.com | linkedin.com/in/ananya-deshmukh-example',
    titles: {
      projects: 'Research publications',
    },
    education: [
      {
        title: 'Ph.D. in Computational Biology',
        subtitle: 'Indian Institute of Science · Bengaluru',
        dates: '2019 – 2024',
        details:
          'Thesis: Scalable graph inference of chromatin-mediated gene regulation in single-cell assays.',
      },
      {
        title: 'M.Sc. in Bioinformatics',
        subtitle: 'University of Hyderabad · Hyderabad',
        dates: '2017 – 2019',
        details: 'University Gold Medalist; GPA 9.4 / 10.0.',
      },
    ],
    projects: [
      {
        title: 'GraphRegNet: Sparse enhancer-promoter inference across scATAC-seq cohorts',
        subtitle: 'A. Deshmukh, S. Rao, V. Nair · Nature Computational Science',
        dates: '2025',
        link: 'https://doi.example.org/graphregnet-2025',
        details:
          'Improved distal enhancer prediction AUROC by 11% across 420K immune cells while cutting GPU memory demand by 3.1x.\nPublished benchmark notebooks and analysis code used by 18 independent academic groups.',
      },
      {
        title: 'Batch-robust trajectory alignment for longitudinal tumor single-cell atlases',
        subtitle: 'S. Rao, A. Deshmukh, R. Das · Bioinformatics',
        dates: '2024',
        link: 'https://doi.example.org/trajectory-align-2024',
        details:
          'Reduced technical batch distortion by 34% across six multi-center datasets without erasing rare drug-tolerant cell states.',
      },
      {
        title: 'Benchmarking imputation bias in sparse spatial transcriptomics pipelines',
        subtitle: 'A. Deshmukh, R. Das · Proceedings of RECOMB',
        dates: '2023',
        link: 'https://doi.example.org/spatial-bench-2023',
        details:
          'Evaluated 12 normalization tools on synthetic and tissue-validated controls, identifying false-positive spatial markers.',
      },
    ],
    credentials:
      'EMBO Short-Term Research Fellowship, 2025\nCSIR Senior Research Fellowship (SRF), 2021 – 2024\nBest Poster Award, ISMB Regulatory Genomics Track, 2023',
    experience: [
      {
        title: 'Postdoctoral Research Fellow',
        subtitle: 'Centre for Cellular and Molecular Biology · Hyderabad',
        dates: '2024 – Present',
        details:
          'Lead single-cell multi-omics analysis across three oncology cohorts totaling 680 patient samples, authoring reproducible containerized pipelines.\nCo-advise two Ph.D. candidates and organize a biweekly statistical genomics reading group for 25 researchers.',
      },
      {
        title: 'Graduate Research Assistant',
        subtitle: 'Indian Institute of Science · Bengaluru',
        dates: '2019 – 2024',
        details:
          'Developed GPU-accelerated matrix-factorization routines in PyTorch, shortening cohort runtime from 14 hours to 47 minutes on HPC clusters.\nCurated QC benchmarks across five public single-cell datasets to guide lab model selection and peer review.',
      },
    ],
    skills:
      'Methods: Single-cell multi-omics, graph neural networks, Bayesian inference, survival analysis\nComputing: Python, R, PyTorch, Scanpy, Seurat, Bioconductor, Nextflow, Snakemake\nInfrastructure: SLURM HPC, Docker, Singularity, Git, LaTeX',
    summary: '',
  },

  Portfolio: {
    ...blank(),
    template: 'Portfolio',
    name: 'Chloe Alvarez',
    role: 'Staff Product Designer',
    contact:
      'New York, NY | chloe.alvarez@example.com | chloealvarez.example.com | linkedin.com/in/chloe-alvarez-example',
    summary:
      'Staff product designer with 7 years crafting accessible fintech workflows, mobile-first web apps, and multi-brand design systems. Pairs qualitative field research with front-end prototyping to ship measurable user outcomes.',
    projects: [
      {
        title: 'Treasury Cash-Flow Canvas',
        subtitle: 'Figma · React · Storybook · D3.js',
        dates: '2025',
        link: 'https://cashflow-canvas.example.org',
        details:
          'Replaced spreadsheet forecasting with interactive scenario timelines for 3,800 CFO teams, lifting weekly feature adoption from 22% to 61%.\nValidated keyboard navigation and high-contrast palettes in WCAG 2.2 AA audits before general availability.',
      },
      {
        title: 'Harbor Design System 3.0',
        subtitle: 'Figma Variables · CSS Tokens · TypeScript',
        dates: '2024',
        link: 'https://harbor-ds.example.org',
        details:
          'Unified 145 web and iOS components with semantic dark/light tokens, trimming engineering UI QA regressions by 41%.\nDocumented usage specs and interactive sandboxes used daily by 65 engineers and 14 designers.',
      },
      {
        title: 'Zero-Friction KYC Capture',
        subtitle: 'Framer · SwiftUI Prototypes · Maze',
        dates: '2023',
        link: 'https://kyc-capture.example.org',
        details:
          'Redesigned mobile document framing with instant glare feedback across 30 usability sessions, raising verification pass rates by 19%.',
      },
    ],
    experience: [
      {
        title: 'Staff Product Designer',
        subtitle: 'Beacon Financial · New York, NY',
        dates: '2023 – Present',
        details:
          'Set design direction across treasury, payments, and onboarding squads, mentoring five product designers through quarterly critiques.\nPartnered with product managers to define activation metrics, cutting time-to-first-transfer for new SMB accounts by 44%.',
      },
      {
        title: 'Senior UX Designer',
        subtitle: 'Civic Health App · Brooklyn, NY',
        dates: '2020 – 2023',
        details:
          'Led end-to-end appointment booking and prescription refill redesigns on iOS and web, lifting patient task completion from 68% to 92%.\nRan 40 moderated interviews with older adults to simplify medical terminology and typography scale.',
      },
      {
        title: 'UI & Web Designer',
        subtitle: 'Union Square Digital · New York, NY',
        dates: '2019 – 2020',
        details:
          'Built responsive marketing sites and interactive component libraries in HTML, CSS, and Webflow for 10 SaaS clients.',
      },
    ],
    skills:
      'Design: Product strategy, design systems, interaction design, responsive web, accessibility (WCAG 2.2)\nResearch: Moderated interviews, usability testing, journey mapping, funnel analysis\nTools: Figma, Framer, Storybook, HTML, CSS, TypeScript, D3.js, Maze',
    education: [
      {
        title: 'BFA in Communication Design',
        subtitle: 'Pratt Institute · Brooklyn, NY',
        dates: '2015 – 2019',
        details: 'President’s List; Focus in digital interaction and typographic systems.',
      },
    ],
    credentials: 'IAAP Certified Professional in Accessibility Core Competencies (CPACC), 2024',
  },

  Ledger: {
    titles: { projects: 'Process improvements' },
    ...blank(),
    template: 'Ledger',
    name: 'Siddharth Menon',
    role: 'Senior Financial Analyst & Chartered Accountant',
    contact:
      'Chennai, India | siddharth.menon@example.com | siddharthmenon.example.com | linkedin.com/in/siddharth-menon-example',
    summary:
      'Chartered Accountant with 8 years in FP&A, statutory audit, treasury forecasting, and ERP controls across manufacturing and SaaS businesses. Combines IFRS/Ind AS rigor with automated driver-based financial modeling.',
    credentials:
      'Chartered Accountant (ACA), ICAI, 2018 (All-India Rank 42)\nCFA Program Level II Candidate (Passed Level I), 2024\nDiploma in IFRS, ACCA, 2022',
    experience: [
      {
        title: 'Senior Financial Analyst, FP&A',
        subtitle: 'Coromandel Industrial Systems · Chennai',
        dates: '2022 – Present',
        details:
          'Own rolling 12-quarter P&L, cash-flow, and capex forecasts for a ₹950 Cr industrial division, tightening variance error from 6.8% to 2.1%.\nAutomated monthly board-pack consolidation using Power Query and SQL, cutting close-to-report cycle time from nine days to four.\nPartnered with plant controllers on working-capital reviews that unlocked ₹38 Cr through receivable aging and inventory turns.',
      },
      {
        title: 'Assistant Manager, Corporate Audit',
        subtitle: 'Vanguard Assurance LLP · Chennai',
        dates: '2019 – 2022',
        details:
          'Directed statutory and internal-control audits for six listed manufacturing and IT clients with turnovers between ₹300 Cr and ₹2,200 Cr.\nIdentified Ind AS 116 lease and revenue-recognition gaps prior to year-end signoff, eliminating post-audit restatements.',
      },
      {
        title: 'Audit Associate',
        subtitle: 'Krishnamurthy & Associates · Bengaluru',
        dates: '2018 – 2019',
        details:
          'Executed fixed-asset reconciliations, GST input-credit checks, and treasury confirmations across 14 mid-market engagements.',
      },
    ],
    education: [
      {
        title: 'M.Com in Finance and Taxation',
        subtitle: 'University of Madras · Chennai',
        dates: '2016 – 2018',
        details: 'First Class with Distinction.',
      },
      {
        title: 'B.Com (Honors) in Accounting',
        subtitle: 'Loyola College · Chennai',
        dates: '2013 – 2016',
        details: 'Top 5% of graduating cohort; Treasurer, Finance Society.',
      },
    ],
    skills:
      'Finance: FP&A, rolling forecasts, statutory audit, Ind AS / IFRS, working-capital management, GST\nModeling: Excel (VBA, Power Query), SQL, Power BI, Anaplan, valuation & unit economics\nSystems: SAP FICO, Oracle ERP Cloud, TallyPrime, Bloomberg Terminal',
    projects: [
      {
        title: 'Automated Close Reconciliation Tool',
        subtitle: 'Python · SQL · Power BI',
        dates: '2024',
        details:
          'Built exception-matching scripts across bank, AP, and GL exports covering 18,000 monthly transactions, cutting manual tick-and-tie hours by 62%.',
      },
    ],
  },

  Care: {
    titles: { projects: 'Quality improvement' },
    ...blank(),
    template: 'Care',
    name: 'Rachel Lindholm',
    role: 'Critical Care Registered Nurse (BSN, RN, CCRN)',
    contact: 'Minneapolis, MN | rachel.lindholm@example.com | linkedin.com/in/rachel-lindholm-example',
    summary:
      'Critical care registered nurse with 7 years managing high-acuity medical-surgical ICU patients, ventilator weaning, and rapid-response triage. Known for calm bedside coordination, evidence-based infection prevention, and mentoring new graduate nurses.',
    credentials:
      'Registered Nurse (RN), Minnesota Board of Nursing, Active\nCritical Care Registered Nurse (CCRN), AACN, 2021 – Present\nAdvanced Cardiovascular Life Support (ACLS) & BLS, AHA, Current\nNIH Stroke Scale (NIHSS) Certification, 2023',
    skills:
      'Clinical: Hemodynamic monitoring, mechanical ventilation, CRRT, sepsis bundles, sedation titration\nCoordination: Rapid-response triage, multidisciplinary rounds, family education, charge-nurse staffing\nSystems: Epic EHR, Smart IV Pumps, Telemetry Central Stations, Bar-Code Medication Admin',
    experience: [
      {
        title: 'Charge Nurse & Senior ICU RN',
        subtitle: 'Northstar Medical Center · Minneapolis, MN',
        dates: '2022 – Present',
        details:
          'Coordinate acuity-based assignments for a 24-bed medical-surgical ICU across 14 bedside nurses, maintaining safe 1:2 staffing ratios.\nChampioned a nurse-driven central-line dressing checklist during daily rounds, cutting CLABSI rates by 43% over 18 months.\nPrecepted 11 new graduate nurses through 16-week critical care residencies, sustaining 91% one-year unit retention.',
      },
      {
        title: 'Critical Care Registered Nurse',
        subtitle: 'Twin Cities Heart & Vascular Hospital · St. Paul, MN',
        dates: '2020 – 2022',
        details:
          'Managed post-operative cardiac, septic shock, and respiratory-failure patients on vasoactive drips, CRRT, and arterial lines.\nCollaborated with respiratory therapists on spontaneous breathing trials, shortening average ventilator duration by 1.3 days.',
      },
      {
        title: 'Step-Down Telemetry RN',
        subtitle: 'Lakeside Regional Hospital · Bloomington, MN',
        dates: '2019 – 2020',
        details:
          'Cared for 4–5 telemetry patients per shift, recognizing early arrhythmia deterioration and escalating rapid-response interventions promptly.',
      },
    ],
    education: [
      {
        title: 'Bachelor of Science in Nursing (BSN)',
        subtitle: 'University of Minnesota · Minneapolis, MN',
        dates: '2015 – 2019',
        details: 'Cum laude; Sigma Theta Tau International Honor Society of Nursing.',
      },
    ],
    projects: [
      {
        title: 'ICU Sepsis Handoff Checklist',
        subtitle: 'Epic SmartPhrases · REDCap · Excel',
        dates: '2024',
        details:
          'Designed an EHR shift-change bundle tracking lactate timing, fluid resuscitation, and antibiotic administration across 260 admissions.\nRaised three-hour sepsis bundle compliance from 74% to 92% within two quarters.',
      },
    ],
  },

  Launch: {
    ...blank(),
    template: 'Launch',
    name: 'Kavya Patel',
    role: 'Computer Science Student · Software Engineering Intern',
    contact:
      'San Jose, CA | kavya.patel@example.com | kavyapatel.example.com | linkedin.com/in/kavya-patel-example',
    projects: [
      {
        title: 'StudySync Room Scheduler',
        subtitle: 'TypeScript · React · Express · PostgreSQL',
        dates: '2026',
        link: 'https://studysync.example.org',
        details:
          'Shipped a calendar-conflict checker and instant room booking flow with JWT auth, serving 340 weekly student study groups.\nIndexed recurring slot queries in PostgreSQL, trimming search response time from 620ms to 95ms.',
      },
      {
        title: 'BudgetLens Receipt Parser',
        subtitle: 'Python · FastAPI · Tesseract OCR · SQLite',
        dates: '2025',
        link: 'https://budgetlens.example.org',
        details:
          'Built an OCR upload API extracting line items and tax totals from phone photos with 89% field accuracy across 400 test receipts.\nAdded automated category tagging and CSV export for monthly student budgeting workshops.',
      },
      {
        title: 'Campus Trail Accessibility Map',
        subtitle: 'React · Leaflet · OpenStreetMap · CSS',
        dates: '2025',
        link: 'https://trail-map.example.org',
        details:
          'Mapped curb ramps, elevators, and steep slopes for 18 campus buildings with keyboard-accessible filtering at a 24-hour hackathon.\nVerified route pins through on-campus walkthroughs with disability-services staff prior to demo judging.',
      },
    ],
    skills:
      'Languages: TypeScript, Python, JavaScript, Java, SQL, HTML/CSS\nFrameworks: React, Node.js, Express, FastAPI, Tailwind CSS, Jest\nTools: Git, GitHub Actions, PostgreSQL, Docker, Postman, Figma',
    education: [
      {
        title: 'B.S. in Computer Science (Expected May 2028)',
        subtitle: 'San Jose State University · San Jose, CA',
        dates: '2024 – May 2028',
        details:
          'GPA: 3.87 / 4.0 · Coursework: Data Structures, Object-Oriented Design, DBMS, Web Programming.',
      },
    ],
    experience: [
      {
        title: 'Software Developer Intern (Part-Time)',
        subtitle: 'SJSU Innovation Lab · San Jose, CA',
        dates: 'Jan 2026 – Present',
        details:
          'Built REST endpoints and React admin filters for a faculty equipment-loan portal, cutting manual spreadsheet tracking by 8 hours weekly.\nConfigured GitHub Actions lint and test workflows across three repositories, catching regressions before pull-request review.',
      },
      {
        title: 'Peer Tutor, Intro to Programming',
        subtitle: 'SJSU Computer Science Department · San Jose, CA',
        dates: 'Aug 2025 – Dec 2025',
        details:
          'Coached 45 first-year students weekly on recursion, debugging, and unit testing, improving lab pass rates by 14%.\nAuthored practice problem sheets and code-tracing guides reused across two subsequent introductory course sections.',
      },
    ],
    summary: '',
    credentials:
      'First Place (Best Accessibility), SpartanHacks 2025\nDean’s Scholar, College of Science, 2024 – 2026',
  },
}

export function gallerySample(template: Resume['template']) {
  const sample = samples[template]
  if (!sample) throw new Error(`Unknown template: ${template}`)
  return structuredClone(sample)
}
