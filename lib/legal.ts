export type LegalBlock = string | string[];

export interface LegalDoc {
  title: string;
  updated: string;
  intro: string;
  sections: { heading: string; blocks: LegalBlock[] }[];
}

/** Shown on both pages. Set NEXT_PUBLIC_CONTACT_EMAIL. */
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "";

const UPDATED = "14 December 2026";

export const TERMS: LegalDoc = {
  title: "Terms of Service",
  updated: UPDATED,
  intro:
    "These terms cover your use of Taskwell, a board where people post small jobs priced in USDC, lock the price in an escrow smart contract on the Stellar network, and pay freelancers from that escrow when the work is done. By signing in, you agree to them. If you don't agree, please don't use Taskwell.",
  sections: [
    {
      heading: "What Taskwell is",
      blocks: [
        "Taskwell connects people who need a task done (posters) with people who can do it (freelancers). The agreement to do a task, and the payment for it, is between the poster and the freelancer. Taskwell is not a party to that agreement, does not employ freelancers, and does not guarantee that any task is done or paid for.",
        "Taskwell is an early project built for Stellar Hacks: Full Orbit. Features may change, break or be removed.",
      ],
    },
    {
      heading: "Your account",
      blocks: [
        [
          "You must be at least 18 years old to use Taskwell.",
          "You sign in with a Google account. Keep one Taskwell account per person.",
          "Use your real name or a name people can recognise you by. You are responsible for the Stellar wallet you link and its keys.",
          "You are responsible for what happens under your account.",
        ],
      ],
    },
    {
      heading: "Posting a task",
      blocks: [
        [
          "Describe the work honestly, with a fair price and a realistic deadline.",
          "A task only goes on the board once you lock its full price in the escrow. Approve the work when it is delivered as described.",
          "You can't accept your own task.",
          "Anything you write on a task, including your contact details, is public. Anyone can see it, signed in or not.",
        ],
      ],
    },
    {
      heading: "Taking on a task",
      blocks: [
        [
          "Only accept work you can deliver by the deadline. If you can't, give the task back so someone else can take it.",
          "Deliver original work, or work you have the right to hand over.",
        ],
      ],
    },
    {
      heading: "Payments and the escrow",
      blocks: [
        [
          "Prices are in USDC, a dollar stablecoin, on the Stellar network. Any naira figure shown is an estimate only.",
          "When a poster funds a task, the full price moves from their wallet into the Taskwell escrow contract. The contract, not Taskwell, decides where it goes next, by these rules:",
        ],
        [
          "The poster approves the work: the freelancer is paid.",
          "The freelancer marks the work delivered and the poster doesn't answer within the review period shown on the task: the freelancer can claim the payment.",
          "Nobody takes the task: the poster can cancel it and get the money back.",
          "The freelancer doesn't deliver by the deadline: the poster can take the money back.",
        ],
        [
          "Taskwell has no key to the escrow and can't move, freeze, reverse or recover money in it, or money sent to the wrong wallet.",
          "Stellar transactions are final. You pay the small network fees for the transactions you sign.",
          "You are responsible for any taxes on what you earn or pay.",
        ],
      ],
    },
    {
      heading: "What you must not do",
      blocks: [
        [
          "Post or take on anything illegal, harmful, hateful, sexual, or meant to deceive or defraud.",
          "Use more than one account to accept your own tasks.",
          "Harass other users, or use their contact details for anything other than the task.",
          "Attack, overload, scrape or try to get around Taskwell's security or rules.",
        ],
      ],
    },
    {
      heading: "Disagreements between users",
      blocks: [
        "If a poster and a freelancer disagree about a task, they need to sort it out between themselves. Taskwell can remove tasks or accounts that break these terms, but it can't decide who is right or move money in the escrow. The escrow has no dispute step yet: once work is delivered, the poster approves it or the freelancer can claim after the review period.",
      ],
    },
    {
      heading: "Ending your use",
      blocks: [
        "You can stop using Taskwell at any time, and ask us to delete your account (see the Privacy Policy). We may remove tasks or close accounts that break these terms or put other users at risk.",
      ],
    },
    {
      heading: "No warranty, and limits on liability",
      blocks: [
        "Taskwell is provided as it is, without any promise that it will work without errors or be available at all times. Payments run on the Stellar network and on wallets and services (Google, Supabase) that we don't control. The escrow contract is new software and may have bugs.",
        "As far as the law allows, Taskwell and the people who build it are not liable for lost funds, lost earnings, or any indirect loss from using Taskwell, from tasks between users, or from those third-party services.",
      ],
    },
    {
      heading: "Changes and law",
      blocks: [
        "We may update these terms. When we do, we change the date at the top. Using Taskwell after a change means you accept the new terms.",
        "These terms are governed by the laws of the Federal Republic of Nigeria.",
      ],
    },
  ],
};

export const PRIVACY: LegalDoc = {
  title: "Privacy Policy",
  updated: UPDATED,
  intro:
    "This policy explains what Taskwell collects when you use it, what is public, who else sees your data, and how to have it deleted. Taskwell collects only what it needs to run the board.",
  sections: [
    {
      heading: "What we collect",
      blocks: [
        [
          "From Google when you sign in: your name, email address, profile picture link and Google account ID.",
          "From your profile: the name you show, your skills, and the Stellar address of the wallet you link.",
          "From tasks: titles, descriptions, prices, deadlines, the contact details you enter, delivery notes and links, and the Stellar addresses and transactions that funded and paid them.",
          "Technical data: your sign-in session is kept in your browser's local storage. Our hosting and database providers keep standard server logs, such as IP addresses and browser type.",
        ],
        "We don't use advertising or tracking cookies, and we don't sell your data.",
      ],
    },
    {
      heading: "What is public",
      blocks: [
        "Taskwell is a public board. Anyone, signed in or not, can see:",
        [
          "your profile: display name, skills and linked Stellar address",
          "every task: its details, the contact details on it, who posted it, who took it, and its Stellar transactions",
        ],
        "Stellar itself is a public ledger: anyone can see the escrow contract, the wallets that used it and the amounts, forever. Your email address is not shown to other users. Only put contact details on a task that you are happy for anyone to see.",
      ],
    },
    {
      heading: "How we use it",
      blocks: [
        [
          "To sign you in and keep your account yours.",
          "To show the board and keep each task's status up to date.",
          "To read each task's state from the Stellar escrow contract and show it on the board.",
          "To keep Taskwell secure and fix problems.",
        ],
      ],
    },
    {
      heading: "Who else processes your data",
      blocks: [
        "Taskwell relies on these services. Each sees only what it needs:",
        [
          "Google: signs you in.",
          "Supabase: stores the database and handles sign-in sessions.",
          "Vercel: hosts the website.",
          "Stellar RPC and Horizon servers (run by the Stellar Development Foundation unless configured otherwise): your browser and our server ask them for wallet balances and task state, and send your signed transactions.",
          "Your wallet app (for example Varial or xBull): it signs transactions on your device. We never see your keys.",
          "CoinGecko: your browser fetches the dollar to naira rate from it to show estimates, so it sees your IP address.",
        ],
      ],
    },
    {
      heading: "How long we keep it",
      blocks: [
        "We keep your profile and tasks while your account exists, so the board keeps an accurate record. Server logs are kept by our providers for their usual periods.",
      ],
    },
    {
      heading: "Your choices and rights",
      blocks: [
        [
          "Change your name, skills and linked wallet at any time on your profile page.",
          "Ask for a copy of your data, a correction, or deletion of your account by emailing us.",
          "When an account is deleted, its profile and the tasks it posted are deleted from Taskwell. Transactions already on Stellar can't be deleted by anyone.",
        ],
        "If you are in Nigeria, the Nigeria Data Protection Act 2023 gives you rights over your personal data, including access, correction and deletion. If you think we've handled your data wrongly, you can complain to the Nigeria Data Protection Commission.",
      ],
    },
    {
      heading: "Security",
      blocks: [
        "Sign-in goes through Google, and the database only lets each person change their own profile and the task steps that are theirs. No system is perfectly secure, so please don't put passwords, private keys, seed phrases or other secrets anywhere on Taskwell. Taskwell will never ask for them.",
      ],
    },
    {
      heading: "Children",
      blocks: [
        "Taskwell is for adults. It is not meant for anyone under 18, and we don't knowingly collect their data.",
      ],
    },
    {
      heading: "Changes",
      blocks: [
        "We may update this policy. When we do, we change the date at the top.",
      ],
    },
  ],
};
