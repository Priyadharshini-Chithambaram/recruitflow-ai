import type { ExtractedResume } from "./types";

export interface MockResumePreset {
  id: string;
  name: string;
  targetRole: string;
  fileName: string;
  description: string;
  data: ExtractedResume;
}

export const mockResumePresets: MockResumePreset[] = [
  {
    id: "alex-rivera",
    name: "Alex Rivera",
    targetRole: "React Developer",
    fileName: "Alex_Rivera_Staff_Frontend.pdf",
    description: "High confidence (93% match). 5 yrs exp, deep React/TypeScript, system design, testing.",
    data: {
      fullName: "Alex Rivera",
      email: "alex.rivera.dev@gmail.com",
      phone: "+91 98451 22345",
      location: "Bengaluru · Hybrid",
      currentTitle: "Senior Frontend Engineer",
      experienceYears: 5,
      linkedin: "https://linkedin.com/in/alex-rivera-dev",
      portfolio: "https://alexrivera.dev",
      summary:
        "Results-driven Senior Frontend Engineer with 5+ years of experience crafting enterprise-grade web applications with React, TypeScript, and Tailwind CSS. Proven track record of improving web vitals by 40% and mentoring 6 junior engineers.",
      skills: [
        "React 19",
        "TypeScript",
        "Next.js",
        "Tailwind CSS",
        "Redux Toolkit",
        "Jest / React Testing Library",
        "Webpack / Vite",
        "Web Vitals",
        "REST / GraphQL",
        "Git",
      ],
      workHistory: [
        {
          id: "exp-1",
          company: "NovaScale Cloud",
          role: "Senior Frontend Engineer",
          duration: "2023 - Present (2 yrs)",
          location: "Bengaluru",
          highlights: [
            "Architected micro-frontend design system in React & TypeScript serving 1.2M daily active users.",
            "Decreased Largest Contentful Paint (LCP) from 3.8s to 1.4s across core product dashboards.",
            "Spearheaded automated unit and integration testing pipelines increasing test coverage to 88%.",
          ],
        },
        {
          id: "exp-2",
          company: "HyperTech Labs",
          role: "Frontend Developer",
          duration: "2021 - 2023 (2 yrs)",
          location: "Bengaluru",
          highlights: [
            "Developed customer-facing dashboard with React, Redux, and Tailwind CSS.",
            "Integrated real-time WebSocket feeds for live financial transaction telemetry.",
            "Collaborated closely with Product and UX teams in agile two-week sprint cycles.",
          ],
        },
        {
          id: "exp-3",
          company: "Zeta Interactive",
          role: "Junior Web Developer",
          duration: "2019 - 2021 (1.5 yrs)",
          location: "Pune",
          highlights: [
            "Maintained responsive marketing web properties and component libraries.",
            "Converted Figma design tokens into clean modular React components.",
          ],
        },
      ],
      education: [
        {
          id: "edu-1",
          degree: "B.Tech in Computer Science & Engineering",
          institution: "National Institute of Technology (NIT)",
          year: "2019",
          grade: "8.6 CGPA",
        },
      ],
      certifications: [
        {
          id: "cert-1",
          name: "AWS Certified Developer – Associate",
          issuer: "Amazon Web Services",
          year: "2024",
        },
        {
          id: "cert-2",
          name: "Meta Certified Frontend Developer",
          issuer: "Meta / Coursera",
          year: "2022",
        },
      ],
      projects: [
        {
          id: "proj-1",
          title: "Pulse Analytics — Realtime Web Dashboard",
          description: "Open-source dashboard monitoring Core Web Vitals with interactive Recharts visualizations.",
          technologies: ["React", "TypeScript", "Tailwind CSS", "Recharts"],
          link: "https://github.com/alexrivera/pulse-analytics",
        },
        {
          id: "proj-2",
          title: "Design Tokens Engine",
          description: "CLI utility to sync Figma variables into Tailwind CSS v4 variables with automated CI verification.",
          technologies: ["TypeScript", "Node.js", "Figma API"],
        },
      ],
      confidenceScores: {
        fullName: 0.99,
        email: 0.98,
        phone: 0.95,
        location: 0.92,
        currentTitle: 0.97,
        experienceYears: 0.94,
        summary: 0.96,
        skills: 0.93,
        workHistory: 0.95,
        education: 0.98,
        certifications: 0.91,
        projects: 0.92,
      },
      flags: [],
    },
  },
  {
    id: "samantha-chen",
    name: "Samantha Chen",
    targetRole: "Node.js Developer / Full Stack",
    fileName: "Samantha_Chen_FullStack_Resume.docx",
    description: "Good match (78% match). 4 yrs exp, strong backend Node.js & PostgreSQL, eligible for Round 2.",
    data: {
      fullName: "Samantha Chen",
      email: "samantha.chen.eng@outlook.com",
      phone: "+91 97112 34890",
      location: "Remote / Bengaluru",
      currentTitle: "Full Stack Engineer (Node/React)",
      experienceYears: 4,
      linkedin: "https://linkedin.com/in/samanthachen-swe",
      portfolio: "",
      summary:
        "Full Stack Developer specializing in high-throughput backend services using Node.js, Express, PostgreSQL, and modern React interfaces. Experienced with distributed queue systems and Docker deployment.",
      skills: [
        "Node.js",
        "TypeScript",
        "Express.js",
        "PostgreSQL",
        "Redis",
        "React",
        "Docker",
        "Kafka",
        "REST APIs",
        "Jest",
      ],
      workHistory: [
        {
          id: "exp-1",
          company: "FinStream Technologies",
          role: "Backend / Fullstack Engineer",
          duration: "2022 - Present (2.5 yrs)",
          location: "Remote",
          highlights: [
            "Designed and deployed event-driven payment reconciliation service handling 450 req/sec with Node.js & Redis.",
            "Optimized Postgres query performance, indexing slow queries to decrease p99 latency by 35%.",
          ],
        },
        {
          id: "exp-2",
          company: "CloudCore Systems",
          role: "Software Engineer",
          duration: "2020 - 2022 (2 yrs)",
          location: "Bengaluru",
          highlights: [
            "Built internal portal using React and Node.js REST services.",
            "Implemented RBAC authentication and session management using Redis and JWT.",
          ],
        },
      ],
      education: [
        {
          id: "edu-1",
          degree: "B.E. in Information Technology",
          institution: "Visvesvaraya Technological University",
          year: "2020",
        },
      ],
      certifications: [
        {
          id: "cert-1",
          name: "Certified Kubernetes Application Developer (CKAD)",
          issuer: "Linux Foundation",
          year: "2023",
        },
      ],
      projects: [
        {
          id: "proj-1",
          title: "Distributed Rate Limiter",
          description: "Sliding-window rate limiter middleware with Redis backend and Prometheus telemetry metrics.",
          technologies: ["Node.js", "Redis", "Express", "Docker"],
        },
      ],
      confidenceScores: {
        fullName: 0.98,
        email: 0.97,
        phone: 0.91,
        location: 0.78, // Medium confidence flag
        currentTitle: 0.94,
        experienceYears: 0.88,
        summary: 0.92,
        skills: 0.89,
        workHistory: 0.93,
        education: 0.96,
        certifications: 0.88,
        projects: 0.85,
      },
      flags: ["Remote location preference detected; requires confirmation on hybrid availability."],
    },
  },
  {
    id: "devon-miller",
    name: "Devon Miller",
    targetRole: "React Developer",
    fileName: "Devon_Miller_Resume_2026.pdf",
    description: "Lower match (48% score). 1.5 yrs exp, missing core enterprise requirements, flagged for review.",
    data: {
      fullName: "Devon Miller",
      email: "devon.miller.coder@yahoo.com",
      phone: "+91 99001 55678",
      location: "Chennai",
      currentTitle: "Junior Frontend Developer",
      experienceYears: 1.5,
      linkedin: "",
      portfolio: "https://devon-miller.github.io",
      summary:
        "Junior frontend developer with 1.5 years experience building landing pages with HTML, CSS, JavaScript, and basic React.",
      skills: ["HTML5", "CSS3", "JavaScript", "Basic React", "Git", "Bootstrap"],
      workHistory: [
        {
          id: "exp-1",
          company: "PixelCraft Agency",
          role: "Junior Web Developer",
          duration: "2024 - Present (1.5 yrs)",
          location: "Chennai",
          highlights: [
            "Built client landing pages and responsive promotional sites using HTML/CSS and basic React.",
          ],
        },
      ],
      education: [
        {
          id: "edu-1",
          degree: "B.Sc in Computer Science",
          institution: "University of Madras",
          year: "2023",
        },
      ],
      certifications: [],
      projects: [
        {
          id: "proj-1",
          title: "Personal Portfolio & Blog",
          description: "Static portfolio website built with React and GitHub pages.",
          technologies: ["React", "CSS"],
        },
      ],
      confidenceScores: {
        fullName: 0.95,
        email: 0.96,
        phone: 0.89,
        location: 0.9,
        currentTitle: 0.82,
        experienceYears: 0.65, // Low/Medium confidence
        summary: 0.75,
        skills: 0.72,
        workHistory: 0.7,
        education: 0.92,
        certifications: 0.4, // Low confidence
        projects: 0.68,
      },
      flags: [
        "Experience (1.5 yrs) is below job minimum threshold (2-5 yrs).",
        "Missing required enterprise skills: TypeScript, Redux, Next.js, and Automated Testing.",
      ],
    },
  },
  {
    id: "duplicate-aarav",
    name: "Aarav Sharma (Duplicate Check)",
    targetRole: "React Developer",
    fileName: "Aarav_Sharma_Updated_2026.pdf",
    description: "Duplicate record test! Uses existing candidate email 'aarav.sharma@mail.com' to trigger duplicate protection.",
    data: {
      fullName: "Aarav Sharma",
      email: "aarav.sharma@mail.com", // Matches C-2001 in mock candidateStore
      phone: "+91 9845100000",
      location: "Bengaluru · Hybrid",
      currentTitle: "Frontend Engineer",
      experienceYears: 3.5,
      linkedin: "https://linkedin.com/in/aarav-sharma-dev",
      portfolio: "",
      summary: "Frontend engineer with 3.5 years experience in React, TypeScript and Redux architectures.",
      skills: ["React", "TypeScript", "Redux", "Tailwind CSS", "Jest"],
      workHistory: [
        {
          id: "exp-1",
          company: "TechNova Solutions",
          role: "Frontend Engineer",
          duration: "2023 - Present",
          location: "Bengaluru",
          highlights: ["Developing customer application portal in React."],
        },
      ],
      education: [
        {
          id: "edu-1",
          degree: "B.Tech IT",
          institution: "VTU Bengaluru",
          year: "2022",
        },
      ],
      certifications: [],
      projects: [],
      confidenceScores: {
        fullName: 0.98,
        email: 0.99,
        phone: 0.96,
        location: 0.95,
        currentTitle: 0.95,
        experienceYears: 0.92,
        summary: 0.92,
        skills: 0.94,
        workHistory: 0.9,
        education: 0.94,
        certifications: 0.5,
        projects: 0.5,
      },
      flags: ["Existing candidate record found with matching email in candidate database."],
    },
  },
];
