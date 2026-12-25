/**
 * Open-house demo data. WIPES the whole database and the uploads/ folder,
 * then seeds a clean, realistic dataset for every role.
 *
 *   node scripts/seedDemo.js --yes
 *
 * Refuses to run unless MONGODB_URI points at a local MongoDB (localhost /
 * 127.0.0.1), so it can never wipe the Render/Atlas database by accident.
 * Every seeded account uses the password in DEMO_PASSWORD below.
 */
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const PDFDocument = require("pdfkit");

const User = require("../models/User");
const Department = require("../models/Department");
const Program = require("../models/Program");
const Term = require("../models/Term");
const Course = require("../models/Course");
const CourseOffering = require("../models/CourseOffering");
const Enrollment = require("../models/Enrollment");
const Material = require("../models/Material");
const Quiz = require("../models/Quiz");
const Question = require("../models/Question");
const QuizAttempt = require("../models/QuizAttempt");
const Answer = require("../models/Answer");
const Assignment = require("../models/Assignment");
const AssignmentSubmission = require("../models/AssignmentSubmission");
const AttendanceSession = require("../models/AttendanceSession");
const AttendanceRecord = require("../models/AttendanceRecord");
const Grade = require("../models/Grade");
const FeeStructure = require("../models/FeeStructure");
const FeeChallan = require("../models/FeeChallan");
const SalarySlip = require("../models/SalarySlip");
const ParentLink = require("../models/ParentLink");
const AdvisorLink = require("../models/AdvisorLink");
const Notification = require("../models/Notification");
const { recomputeAttemptScore } = require("../utils/scoring");
const { percentageToGrade } = require("../utils/gradeScale");
const { extractText, computeChunkEmbeddings } = require("../services/ragEngine");

const DEMO_PASSWORD = "Novva@2026";
const UPLOADS = path.join(__dirname, "..", "uploads");
const DIRS = {
  materials: path.join(UPLOADS, "materials"),
  questions: path.join(UPLOADS, "assignments", "questions"),
  submissions: path.join(UPLOADS, "assignments", "submissions"),
};

const day = 24 * 60 * 60 * 1000;
const now = Date.now();
const daysAgo = (n) => new Date(now - n * day);
const daysAhead = (n) => new Date(now + n * day);

// ------------------------------------------------------------------ lecture content
const LECTURES = {
  CS201: [
    {
      title: "Week 3 - Stacks and Queues",
      topic: "Stacks and Queues",
      body: [
        "A stack is a linear data structure that follows the Last In, First Out (LIFO) principle: the last element pushed onto the stack is the first one popped off. The main operations are push (add to the top), pop (remove from the top) and peek (read the top without removing it). All three run in O(1) time.",
        "Stacks are used for function calls (the call stack), undo features in editors, checking balanced parentheses and evaluating postfix expressions. A stack can be implemented with an array, where a top index points to the last element, or with a linked list, where pushing and popping happen at the head.",
        "Pushing onto a full array-based stack causes a stack overflow, and popping from an empty stack causes a stack underflow. A dynamic array or a linked list avoids the fixed size limit.",
        "A queue follows the First In, First Out (FIFO) principle: elements are added at the rear (enqueue) and removed from the front (dequeue). Queues are used in printer spooling, CPU scheduling and breadth-first search.",
        "A simple array queue wastes space after several dequeues, so a circular queue reuses the empty slots by wrapping the front and rear indexes around with the modulo operator: rear = (rear + 1) % capacity. A deque (double-ended queue) allows insertion and deletion at both ends, and a priority queue removes the element with the highest priority first, usually implemented with a binary heap.",
      ],
    },
    {
      title: "Week 5 - Binary Search Trees",
      topic: "Trees",
      body: [
        "A tree is a hierarchical data structure made of nodes connected by edges. The top node is the root, nodes with no children are leaves, and the height of a tree is the number of edges on the longest path from the root to a leaf.",
        "A binary tree is a tree in which every node has at most two children, called the left child and the right child. A binary search tree (BST) adds an ordering rule: every value in the left subtree of a node is smaller than the node, and every value in the right subtree is larger.",
        "Searching a BST starts at the root and moves left or right by comparing the key, so search, insert and delete take O(h) time, where h is the height. In a balanced tree h is about log n, but if keys are inserted in sorted order the tree becomes a linked list and operations degrade to O(n).",
        "There are three depth-first traversals: in-order (left, node, right), pre-order (node, left, right) and post-order (left, right, node). An in-order traversal of a BST visits the keys in sorted order. Level-order traversal visits the tree level by level using a queue.",
        "Deleting a node with two children replaces it with its in-order successor (the smallest value in its right subtree). Self-balancing trees such as AVL trees keep the height at O(log n) by performing rotations after insertions and deletions.",
      ],
    },
  ],
  DB101: [
    {
      title: "Lecture 4 - Normalization",
      topic: "Normalization",
      body: [
        "Normalization is the process of organising the columns and tables of a relational database to reduce data redundancy and avoid update, insert and delete anomalies.",
        "First Normal Form (1NF) requires that every column holds atomic values and that there are no repeating groups. A table storing several phone numbers in one cell is not in 1NF.",
        "Second Normal Form (2NF) requires 1NF and that every non-key attribute depends on the whole primary key, not on part of a composite key. Partial dependencies are removed by moving those attributes into a separate table.",
        "Third Normal Form (3NF) requires 2NF and no transitive dependencies: a non-key attribute must not depend on another non-key attribute. For example, if a Student table stores DepartmentID and DepartmentName, DepartmentName depends on DepartmentID, so it belongs in a Department table.",
        "Boyce-Codd Normal Form (BCNF) is a stricter version of 3NF in which every determinant is a candidate key. Normalization improves consistency, while denormalization is sometimes used later to speed up read-heavy queries.",
      ],
    },
    {
      title: "Lecture 6 - SQL Joins",
      topic: "SQL",
      body: [
        "A join combines rows from two or more tables based on a related column, usually a foreign key that refers to a primary key.",
        "An INNER JOIN returns only the rows that have matching values in both tables. A LEFT JOIN returns all rows from the left table and the matching rows from the right table, filling the missing values with NULL. A RIGHT JOIN does the same in the other direction, and a FULL OUTER JOIN returns all rows from both tables.",
        "A CROSS JOIN returns the Cartesian product of two tables, pairing every row of the first with every row of the second. A self join joins a table with itself, for example to find each employee's manager in an Employee table.",
        "Aggregate functions such as COUNT, SUM, AVG, MIN and MAX are used with GROUP BY to summarise rows, and HAVING filters groups after aggregation, while WHERE filters rows before it.",
      ],
    },
  ],
  CS310: [
    {
      title: "Lecture 3 - CPU Scheduling",
      topic: "CPU Scheduling",
      body: [
        "CPU scheduling decides which process in the ready queue gets the CPU next. Its goals are high CPU utilisation, high throughput, and low waiting, turnaround and response times.",
        "First-Come, First-Served (FCFS) runs processes in arrival order. It is simple but suffers from the convoy effect, where short processes wait behind a long one.",
        "Shortest Job First (SJF) runs the process with the smallest burst time first and gives the minimum average waiting time, but it needs the burst time in advance and can starve long processes.",
        "Round Robin (RR) gives each process a fixed time quantum and moves it to the back of the ready queue when the quantum expires. A very large quantum makes RR behave like FCFS, while a very small one causes too many context switches.",
        "Priority scheduling runs the highest-priority process first. Low-priority processes can starve, which is solved by aging: gradually increasing the priority of processes that have waited a long time.",
      ],
    },
    {
      title: "Lecture 5 - Deadlocks",
      topic: "Deadlocks",
      body: [
        "A deadlock is a situation in which a set of processes are blocked forever because each one holds a resource and waits for a resource held by another process in the set.",
        "Four conditions must hold at the same time for a deadlock to occur: mutual exclusion, hold and wait, no preemption, and circular wait.",
        "Deadlock prevention breaks at least one of these conditions, for example by requiring a process to request all its resources at once or by ordering resources so that circular wait is impossible.",
        "Deadlock avoidance uses extra information about future requests. The Banker's algorithm grants a request only if the system stays in a safe state, meaning there is an order in which every process can finish.",
        "Deadlock detection lets deadlocks happen, detects them with a resource-allocation or wait-for graph, and recovers by terminating processes or preempting resources.",
      ],
    },
  ],
  SE301: [
    {
      title: "Lecture 2 - Agile and Scrum",
      topic: "Agile",
      body: [
        "Agile software development delivers working software in short iterations and welcomes changing requirements. The Agile Manifesto values individuals and interactions, working software, customer collaboration and responding to change.",
        "Scrum is an agile framework with three roles: the Product Owner, who manages the product backlog; the Scrum Master, who removes impediments; and the Development Team, which builds the increment.",
        "Work is done in sprints of one to four weeks. Each sprint starts with sprint planning, has a short daily stand-up, and ends with a sprint review of the increment and a sprint retrospective on the process.",
        "User stories describe features from the user's point of view: As a <role>, I want <goal> so that <benefit>. Each story is estimated in story points and has acceptance criteria that define when it is done.",
      ],
    },
  ],
};

function writePdf(file, title, paragraphs) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 60 });
    const out = fs.createWriteStream(file);
    doc.pipe(out);
    doc.fontSize(18).text(title, { underline: false });
    doc.moveDown();
    doc.fontSize(11);
    for (const p of paragraphs) {
      doc.text(p, { align: "justify" });
      doc.moveDown(0.8);
    }
    doc.end();
    out.on("finish", resolve);
    out.on("error", reject);
  });
}

let fileSeq = 0;
const fileName = (ext) => `${now}-${String(++fileSeq).padStart(4, "0")}.${ext}`;

// ------------------------------------------------------------------ main
async function main() {
  if (!process.argv.includes("--yes")) {
    console.error("This wipes the database and uploads/. Re-run with --yes to continue.");
    process.exit(1);
  }
  const uri = process.env.MONGODB_URI || "";
  if (!/mongodb:\/\/(localhost|127\.0\.0\.1)/.test(uri)) {
    console.error("Refusing to run: MONGODB_URI is not a local MongoDB.");
    process.exit(1);
  }

  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  // Load every model so all indexes (including ones this script never writes to) are rebuilt.
  for (const f of fs.readdirSync(path.join(__dirname, "..", "models"))) require(path.join(__dirname, "..", "models", f));
  for (const name of mongoose.modelNames()) await mongoose.model(name).syncIndexes();
  for (const dir of Object.values(DIRS)) {
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
  }

  // ---------------- users
  const mk = async (name, email, role, extra = {}) => {
    // mustChangePassword: false — demo accounts share a known password and
    // must log straight into their dashboards, never the forced-change screen.
    const u = new User({ name, email, role, mustChangePassword: false, ...extra });
    await u.setPassword(DEMO_PASSWORD);
    return u.save();
  };
  const dept = await Department.create({ name: "Computer Science", code: "CS" });

  const admin = await mk("System Admin", "admin@novva.demo", "admin");
  const ayesha = await mk("Dr. Ayesha Khan", "ayesha.khan@novva.demo", "teacher");
  const sana = await mk("Prof. Sana Malik", "sana.malik@novva.demo", "teacher");
  const registrar = await mk("Kamran Ali", "registrar@novva.demo", "registrar");
  const hod = await mk("Dr. Imran Shah", "hod.cs@novva.demo", "hod", { department: dept._id });
  const advisor = await mk("Ms. Fatima Iqbal", "advisor.cs@novva.demo", "advisor");
  const parent = await mk("Tariq Raza", "parent.raza@novva.demo", "parent");

  const studentNames = [
    ["Ali Raza", "ali.raza"], ["Bilal Ahmed", "bilal.ahmed"], ["Zara Sheikh", "zara.sheikh"],
    ["Hira Fatima", "hira.fatima"], ["Usman Tariq", "usman.tariq"], ["Maryam Javed", "maryam.javed"],
    ["Hamza Iqbal", "hamza.iqbal"], ["Ayesha Noor", "ayesha.noor"],
  ];
  const students = [];
  for (const [n, e] of studentNames) students.push(await mk(n, `${e}@novva.demo`, "student"));
  const [ali, bilal, zara, hira, usman, maryam, hamza, noor] = students;

  // ---------------- terms, catalog, program
  const spring = await Term.create({
    name: "Spring 2026", startDate: new Date("2026-02-02"), endDate: new Date("2026-06-12"), isActive: false,
  });
  const fall = await Term.create({
    name: "Fall 2026", startDate: new Date("2026-09-07"), endDate: new Date("2027-01-15"), isActive: true,
    registrationOpensAt: daysAgo(10), registrationClosesAt: daysAhead(40),
  });

  const C = {};
  const course = async (code, title, description, creditHours, prerequisites = []) => {
    C[code] = await Course.create({ code, title, description, creditHours, prerequisites, department: dept._id });
    return C[code];
  };
  await course("CS101", "Programming Fundamentals", "Variables, control flow, functions and arrays in C++.", 4);
  await course("MATH101", "Calculus and Analytical Geometry", "Limits, derivatives and integrals.", 3);
  await course("ENG101", "Functional English", "Reading, writing and presentation skills.", 3);
  await course("CS201", "Data Structures", "Stacks, queues, linked lists, trees, heaps and hashing.", 3, [C.CS101._id]);
  await course("DB101", "Database Systems", "Relational model, SQL, normalization and transactions.", 3);
  await course("CS310", "Operating Systems", "Processes, scheduling, synchronization, deadlocks and memory.", 3);
  await course("SE301", "Software Engineering", "Agile processes, requirements, design and testing.", 3);
  await course("CS340", "Artificial Intelligence", "Search, knowledge representation and machine learning basics.", 3, [C.CS201._id]);
  await course("SE310", "Human Computer Interaction", "Usability, prototyping and user-centred design.", 3);
  await course("MATH201", "Linear Algebra", "Matrices, vector spaces and linear transformations.", 3);

  const program = await Program.create({
    name: "BS Software Engineering", code: "BSSE",
    requiredCourses: ["CS101", "MATH101", "ENG101", "CS201", "DB101", "CS310", "SE301"].map((c) => C[c]._id),
    totalCreditHoursRequired: 130, minGpaToGraduate: 2.0,
  });
  await User.updateMany({ role: "student" }, { $set: { program: program._id } });

  // ---------------- offerings
  const O = {};
  const offering = async (key, code, term, teacher, capacity, schedule, enrolled) => {
    O[key] = await CourseOffering.create({
      course: C[code]._id, term: term._id, teacher: teacher._id, sectionLabel: "A", capacity, schedule,
      enrolledCount: enrolled.length,
    });
    for (const s of enrolled) await Enrollment.create({ student: s._id, courseOffering: O[key]._id });
    return O[key];
  };
  const springClass = [ali, bilal, zara, hira, usman, maryam];
  await offering("CS101s", "CS101", spring, ayesha, 40, [], springClass);
  await offering("MATH101s", "MATH101", spring, sana, 40, [], springClass);
  await offering("ENG101s", "ENG101", spring, sana, 40, [], springClass);

  const MW = (s, e, room) => [{ dayOfWeek: 1, startTime: s, endTime: e, room }, { dayOfWeek: 3, startTime: s, endTime: e, room }];
  const TT = (s, e, room) => [{ dayOfWeek: 2, startTime: s, endTime: e, room }, { dayOfWeek: 4, startTime: s, endTime: e, room }];
  await offering("CS201", "CS201", fall, ayesha, 40, MW("09:00", "10:30", "Room 101"), [ali, bilal, zara, hira, usman, maryam]);
  await offering("DB101", "DB101", fall, ayesha, 40, TT("11:00", "12:30", "Lab 2"), [ali, bilal, zara, hira, hamza]);
  await offering("CS310", "CS310", fall, sana, 40, MW("11:00", "12:30", "Room 204"), [ali, zara, usman, maryam, noor]);
  await offering("SE301", "SE301", fall, sana, 40, TT("14:00", "15:30", "Room 305"), [bilal, hira, hamza, noor]);
  // Open for self-registration during the demo:
  await offering("SE310", "SE310", fall, sana, 30, [{ dayOfWeek: 5, startTime: "09:00", endTime: "12:00", room: "Room 110" }], []);
  await offering("CS340", "CS340", fall, ayesha, 30, TT("09:00", "10:30", "Room 101"), []);
  await offering("MATH201", "MATH201", fall, sana, 2, MW("09:30", "11:00", "Room 120"), []);

  // ---------------- spring grades (transcript, degree audit)
  const springPct = {
    [ali._id]: [91, 84, 88], [bilal._id]: [78, 72, 81], [zara._id]: [95, 89, 92],
    [hira._id]: [86, 90, 79], [usman._id]: [68, 74, 77], [maryam._id]: [82, 65, 88],
  };
  for (const s of springClass) {
    const pcts = springPct[s._id];
    for (const [i, key] of ["CS101s", "MATH101s", "ENG101s"].entries()) {
      const g = percentageToGrade(pcts[i]);
      await Grade.create({
        student: s._id, courseOffering: O[key]._id, finalLetter: g.letter, finalPoints: g.points,
        finalPercentage: pcts[i], finalizedBy: i === 0 ? ayesha._id : sana._id, finalizedAt: new Date("2026-06-20"),
      });
    }
  }

  // ---------------- materials (real PDFs, readable by the chatbot and quiz generator)
  for (const [code, lectures] of Object.entries(LECTURES)) {
    const off = O[code];
    for (const [i, lec] of lectures.entries()) {
      const name = fileName("pdf");
      const file = path.join(DIRS.materials, name);
      await writePdf(file, lec.title, lec.body);
      await Material.create({
        courseOffering: off._id, uploadedBy: off.teacher, title: lec.title, fileName: `${lec.title}.pdf`,
        fileUrl: name, fileType: "pdf", fileSize: fs.statSync(file).size, createdAt: daysAgo(30 - i * 10),
      });
    }
  }

  // ---------------- quizzes, attempts, answers
  const quizzes = [
    {
      key: "CS201", title: "Quiz 1 - Stacks and Queues", teacher: ayesha, duration: 15, ago: 12,
      questions: [
        ["mcq", "Which principle does a stack follow?", ["FIFO", "LIFO", "Random access", "Priority order"], 1, "Stacks and Queues"],
        ["mcq", "Which operation removes an element from the front of a queue?", ["Push", "Pop", "Dequeue", "Peek"], 2, "Stacks and Queues"],
        ["mcq", "What is the time complexity of push on an array-based stack (with free space)?", ["O(1)", "O(log n)", "O(n)", "O(n log n)"], 0, "Stacks and Queues"],
        ["mcq", "In a circular queue, how is the rear index advanced?", ["rear = rear - 1", "rear = (rear + 1) % capacity", "rear = rear * 2", "rear = 0"], 1, "Stacks and Queues"],
        ["subjective", "Explain one real-world use of a stack and why a stack fits that use.", null, null, "Stacks and Queues", 5],
      ],
      answers: {
        ali: [1, 2, 0, 1, ["The undo feature in a text editor uses a stack: every edit is pushed, and undo pops the most recent edit first, which is exactly LIFO.", 5]],
        bilal: [1, 3, 0, 0, ["Browser back button keeps pages in a stack so the last page opens first.", 3]],
        zara: [1, 2, 0, 1, ["Function calls use the call stack. When a function calls another, its frame is pushed, and when it returns the frame is popped, so the latest call finishes first.", 5]],
        hira: [1, 2, 2, 1, ["A stack of plates, you take the top plate first.", "pending", 2, "The answer gives a valid everyday LIFO example but does not connect it to a computing use or explain the push/pop behaviour in detail."]],
        usman: [0, 2, 0, 3, ["Checking balanced brackets in code: each opening bracket is pushed and popped when its closing bracket appears.", "pending", 4, "Correct computing use with a clear link to push and pop; it could mention what happens when the stack is not empty at the end."]],
        maryam: [1, 1, 0, 1, ["Undo in Photoshop uses a stack.", 2]],
      },
    },
    {
      key: "CS201", title: "Quiz 2 - Binary Search Trees", teacher: ayesha, duration: 15, ago: 4,
      questions: [
        ["mcq", "In a BST, where are values smaller than a node stored?", ["Right subtree", "Left subtree", "Parent node", "Any leaf"], 1, "Trees"],
        ["mcq", "Which traversal of a BST visits keys in sorted order?", ["Pre-order", "Post-order", "In-order", "Level-order"], 2, "Trees"],
        ["mcq", "What is the worst-case search time in an unbalanced BST?", ["O(1)", "O(log n)", "O(n)", "O(n^2)"], 2, "Trees"],
        ["mcq", "Which node replaces a deleted node that has two children?", ["Its parent", "Its in-order successor", "The root", "Any leaf"], 1, "Trees"],
      ],
      answers: {
        ali: [1, 0, 1, 0], bilal: [1, 2, 2, 1], zara: [1, 2, 2, 1], hira: [1, 2, 1, 1],
      },
    },
    {
      key: "DB101", title: "Quiz 1 - Normalization", teacher: ayesha, duration: 10, ago: 8,
      questions: [
        ["mcq", "Which normal form requires atomic values in every column?", ["1NF", "2NF", "3NF", "BCNF"], 0, "Normalization"],
        ["mcq", "2NF removes which kind of dependency?", ["Transitive", "Partial", "Multivalued", "Join"], 1, "Normalization"],
        ["mcq", "A non-key attribute depending on another non-key attribute violates:", ["1NF", "2NF", "3NF", "None"], 2, "Normalization"],
        ["mcq", "Which join returns all rows of the left table?", ["INNER JOIN", "LEFT JOIN", "CROSS JOIN", "SELF JOIN"], 1, "SQL"],
      ],
      answers: {
        ali: [0, 1, 2, 1], bilal: [0, 0, 2, 1], zara: [0, 1, 2, 1], hira: [0, 1, 1, 1], hamza: [0, 1, 2, 0],
      },
    },
    {
      key: "CS310", title: "Quiz 1 - CPU Scheduling", teacher: sana, duration: 10, ago: 6,
      questions: [
        ["mcq", "Which algorithm suffers from the convoy effect?", ["FCFS", "Round Robin", "SJF", "Priority with aging"], 0, "CPU Scheduling"],
        ["mcq", "Which algorithm gives the minimum average waiting time?", ["FCFS", "SJF", "Round Robin", "Priority"], 1, "CPU Scheduling"],
        ["mcq", "Aging is used to prevent:", ["Deadlock", "Starvation", "Thrashing", "Fragmentation"], 1, "CPU Scheduling"],
        ["subjective", "List the four necessary conditions for a deadlock.", null, null, "Deadlocks", 4],
      ],
      answers: {
        ali: [0, 2, 1, ["Mutual exclusion, hold and wait, no preemption and circular wait.", 4]],
        zara: [0, 1, 1, ["Mutual exclusion, hold and wait, no preemption, circular wait.", 4]],
        usman: [1, 1, 0, ["Mutual exclusion and circular wait.", 2]],
        maryam: [0, 1, 1, ["mutual exclusion, hold & wait, circular wait", "pending", 3, "Three of the four conditions are listed correctly; no preemption is missing."]],
      },
    },
  ];
  const byKey = { ali, bilal, zara, hira, usman, maryam, hamza, noor };
  for (const q of quizzes) {
    const quiz = await Quiz.create({
      courseOffering: O[q.key]._id, title: q.title, createdBy: q.teacher._id, durationMinutes: q.duration,
      isPublished: true, createdAt: daysAgo(q.ago + 2),
    });
    const qs = [];
    for (const [i, [type, text, options, correct, topic, maxScore]] of q.questions.entries()) {
      qs.push(await Question.create({
        quiz: quiz._id, type, text, topic, order: i,
        ...(type === "mcq" ? { options, correctOptionIndex: correct } : { maxScore }),
      }));
    }
    for (const [who, picks] of Object.entries(q.answers)) {
      const startedAt = daysAgo(q.ago);
      const attempt = await QuizAttempt.create({
        quiz: quiz._id, student: byKey[who]._id, startedAt, submittedAt: new Date(startedAt.getTime() + 9 * 60000),
      });
      for (const [i, pick] of picks.entries()) {
        const question = qs[i];
        if (question.type === "mcq") {
          await Answer.create({ attempt: attempt._id, question: question._id, selectedOptionIndex: pick, gradeStatus: "not_applicable" });
        } else if (pick[1] === "pending") {
          await Answer.create({
            attempt: attempt._id, question: question._id, textAnswer: pick[0], gradeStatus: "pending",
            aiDraftScore: pick[2], aiDraftJustification: pick[3],
          });
        } else {
          await Answer.create({
            attempt: attempt._id, question: question._id, textAnswer: pick[0], gradeStatus: "graded", score: pick[1],
            feedback: pick[1] >= 4 ? "Clear and correct." : "Partly correct; add more detail.",
            aiDraftScore: pick[1], aiDraftJustification: "Draft suggested by AI and approved by the teacher.",
            gradedBy: q.teacher._id, gradedAt: daysAgo(q.ago - 1),
          });
        }
      }
      await recomputeAttemptScore(attempt._id);
    }
  }
  // An unpublished draft, to show the review-before-publish step:
  const draft = await Quiz.create({ courseOffering: O.SE301._id, title: "Quiz 1 - Agile and Scrum (draft)", createdBy: sana._id, durationMinutes: 10, isPublished: false });
  await Question.create({ quiz: draft._id, type: "mcq", text: "Who manages the product backlog in Scrum?", options: ["Scrum Master", "Product Owner", "Development Team", "Stakeholder"], correctOptionIndex: 1, topic: "Agile", order: 0 });

  // ---------------- assignment with submissions
  const aName = fileName("pdf");
  const aFile = path.join(DIRS.questions, aName);
  await writePdf(aFile, "Assignment 1 - Implement a Stack", [
    "Implement a stack class in C++ using a dynamic array. Provide push, pop, peek, isEmpty and size operations.",
    "Your pop and peek functions must handle an empty stack safely (stack underflow). When the array is full, double its capacity.",
    "Write a short main function that uses your stack to check whether a string of brackets such as {[()]} is balanced.",
    "Submit a single .txt or .pdf file with your code and a short explanation of the time complexity of each operation.",
  ]);
  const asg = await Assignment.create({
    courseOffering: O.CS201._id, createdBy: ayesha._id, title: "Assignment 1 - Implement a Stack",
    description: "Array-based stack with a balanced-brackets checker.", dueDate: daysAhead(5), maxScore: 10,
    fileName: "Assignment 1 - Implement a Stack.pdf", fileUrl: aName, fileType: "pdf", fileSize: fs.statSync(aFile).size,
    createdAt: daysAgo(7),
  });
  const submit = async (student, text, extra) => {
    const n = fileName("txt");
    const f = path.join(DIRS.submissions, n);
    fs.writeFileSync(f, text);
    return AssignmentSubmission.create({
      assignment: asg._id, student: student._id, fileName: `${student.name.split(" ")[0]}_stack.txt`, fileUrl: n,
      fileType: "txt", fileSize: fs.statSync(f).size, submittedAt: daysAgo(1), isLate: false, ...extra,
    });
  };
  await submit(bilal, "class Stack { int* a; int top, cap; ... }\npush/pop/peek are O(1), resize is O(n) but amortised O(1).\nBalanced brackets: push opening, pop on closing, stack must be empty at the end.", {
    gradeStatus: "graded", score: 8, feedback: "Good implementation; handle underflow in peek as well.", aiDraftScore: 8,
    aiDraftJustification: "Covers all operations and the bracket checker; underflow handling in peek is missing.", gradedBy: ayesha._id, gradedAt: daysAgo(0.5),
  });
  await submit(ali, "Stack with dynamic array, doubling on full. push O(1) amortised, pop O(1), peek O(1).\nBracket checker uses the stack and returns false on underflow or leftovers.", {
    gradeStatus: "pending", aiDraftScore: 9, aiDraftJustification: "All required operations, resizing and the bracket checker are described with correct complexities; code listing is brief.",
  });

  // ---------------- attendance
  for (const key of ["CS201", "DB101", "CS310"]) {
    const off = O[key];
    const roster = (await Enrollment.find({ courseOffering: off._id })).map((e) => e.student);
    for (let s = 0; s < 6; s++) {
      const session = await AttendanceSession.create({ courseOffering: off._id, date: daysAgo(30 - s * 5), topic: `Week ${s + 1}`, createdBy: off.teacher });
      for (const st of roster) {
        let status = "present";
        if (String(st) === String(zara._id) && key === "DB101" && s % 2 === 0) status = "absent";
        if (String(st) === String(usman._id) && s === 3) status = "late";
        await AttendanceRecord.create({ session: session._id, student: st, status, markedAt: session.date });
      }
    }
  }

  // ---------------- fees and salaries
  await FeeStructure.create({ term: fall._id, perCreditHourRate: 8000, fixedFees: 5000 });
  let seq = 0;
  for (const s of students) {
    const ens = await Enrollment.find({ student: s._id }).populate({ path: "courseOffering", populate: "course" });
    const credits = ens.filter((e) => String(e.courseOffering.term) === String(fall._id)).reduce((n, e) => n + e.courseOffering.course.creditHours, 0);
    if (!credits) continue;
    await FeeChallan.create({
      student: s._id, term: fall._id, challanNumber: `CH-2026-${String(++seq).padStart(4, "0")}`,
      amount: credits * 8000 + 5000, dueDate: daysAhead(10), description: `Fall 2026 tuition (${credits} credit hours)`,
      status: [ali, zara, hira].includes(s) ? "paid" : "unpaid",
    });
  }
  for (const [t, basic] of [[ayesha, 180000], [sana, 165000]]) {
    for (const month of ["October 2026", "November 2026"]) {
      await SalarySlip.create({ employee: t._id, month, basicSalary: basic, allowances: 25000, deductions: 12000 });
    }
  }

  // ---------------- links and notifications
  await ParentLink.create({ parent: parent._id, student: ali._id, relation: "father" });
  await AdvisorLink.create({ advisor: advisor._id, student: ali._id });
  await AdvisorLink.create({ advisor: advisor._id, student: bilal._id });
  for (const s of [ali, bilal, zara]) {
    await Notification.create({ user: s._id, type: "quiz_published", title: "New quiz published", message: "Quiz 2 - Binary Search Trees is now available in Data Structures.", read: true });
    await Notification.create({ user: s._id, type: "fee_challan_issued", title: "Fee challan issued", message: "Your Fall 2026 fee challan has been issued.", read: false });
  }
  await Notification.create({ user: bilal._id, type: "assignment_graded", title: "Assignment graded", message: "Assignment 1 - Implement a Stack was graded: 8/10.", read: false });

  // ---------------- course announcements (calendar/announcements feature)
  // Self-contained block: requires its own model and writes the matching
  // per-student notifications directly (notifyUsers would also try to email).
  {
    const Announcement = require("../models/Announcement");
    const announcements = [
      [O.CS201, ayesha, "Quiz 3 next Monday", "Quiz 3 on hashing will open next Monday at 9:00 AM. Revise collision handling and load factor from Week 6.", daysAgo(2)],
      [O.CS310, sana, "Room change this Wednesday", "This Wednesday's lecture moves to Room 210 because of the department seminar. Same time, 11:00 AM.", daysAgo(1)],
    ];
    for (const [off, author, title, message, createdAt] of announcements) {
      await Announcement.create({ courseOffering: off._id, author: author._id, title, message, createdAt });
      const course = await Course.findById(off.course);
      const roster = (await Enrollment.find({ courseOffering: off._id })).map((e) => e.student);
      for (const st of roster) {
        await Notification.create({ user: st, type: "announcement_posted", title: `${course.code}: ${title}`, message, read: false });
      }
    }
  }

  // ---------------- embeddings (semantic search); skipped quietly if Gemini is unavailable
  let embedded = 0;
  for (const [Model, dir] of [[Material, DIRS.materials], [Assignment, DIRS.questions]]) {
    for (const doc of await Model.find()) {
      try {
        const text = await extractText(path.join(dir, doc.fileUrl), doc.fileType);
        const embeddings = await computeChunkEmbeddings(text);
        if (embeddings.length) { await Model.updateOne({ _id: doc._id }, { embeddings }); embedded++; }
      } catch (e) { /* keyword search still works without embeddings */ }
    }
  }
  console.log(`Embeddings computed for ${embedded} lecture/assignment files.`);

  console.log("Demo data seeded. Password for every account:", DEMO_PASSWORD);
  for (const u of await User.find().sort({ role: 1, name: 1 })) console.log(`  ${u.role.padEnd(9)} ${u.email}  (${u.name})`);
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await mongoose.disconnect();
  process.exit(1);
});
