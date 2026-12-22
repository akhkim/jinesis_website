export const LINKS = {
  scholar: 'https://scholar.google.com/citations?user=Mdr6wjUAAAAJ',
  join: 'https://zhijing-jin.com/home/index.php/openings/',
  piWebsiteFallback: 'https://zhijing-jin.com/',
  piEmail: 'mailto:zjin.admin@cs.toronto.edu',
  x: 'https://x.com/ZhijingJin',
  winston: 'https://news.mit.edu/2019/patrick-winston-professor-obituary-0719',
} as const;

export const RESEARCH_AREAS = [
  { group: 'Spotlight', name: 'AI & Democracy', line: 'Political bias, human-rights judgments and tracking authoritarianism with LLMs.' },
  { group: 'Causality', name: 'Causal AI for Science', line: 'Benchmarks and agents that automate causal inference in real research.' },
  { group: 'Agents', name: 'Multi-Agent LLMs', line: 'How societies of LLM agents cooperate, deceive and govern themselves.' },
  { group: 'AI Safety', name: 'Adversarial Defense', line: 'Open safeguards and stress tests for jailbreaks, tampering and injection.' },
  { group: 'AI Safety', name: 'LLM Interpretability', line: 'Circuits, probes, data attribution and learning dynamics.' },
  { group: 'AI Safety', name: 'Agentic Misalignment', line: 'Sycophancy, deception, alignment faking and swarm-level risks.' },
  { group: 'Training', name: 'Post-Training LLMs', line: 'Curricula and RL for reasoning that transfers across domains.' },
  { group: 'Tools', name: 'AI for Research Workflows', line: 'Open tools that automate repetitive academic tasks.' },
] as const;
