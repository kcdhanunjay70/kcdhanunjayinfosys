const companies = [
  ['tcs', 'TCS', 'banking transaction'],
  ['infosys', 'Infosys', 'insurance claim'],
  ['wipro', 'Wipro', 'service ticket'],
  ['hcltech', 'HCLTech', 'device telemetry'],
  ['tech-mahindra', 'Tech Mahindra', 'telecom usage'],
  ['cognizant', 'Cognizant', 'healthcare appointment'],
  ['accenture', 'Accenture', 'cloud migration'],
  ['capgemini', 'Capgemini', 'inventory'],
  ['ibm', 'IBM', 'hybrid cloud workload'],
  ['deloitte', 'Deloitte', 'audit evidence'],
  ['amazon', 'Amazon', 'warehouse shipment'],
  ['google', 'Google', 'search indexing'],
  ['microsoft', 'Microsoft', 'document collaboration'],
  ['adobe', 'Adobe', 'image rendering'],
  ['oracle', 'Oracle', 'database transaction'],
  ['sap', 'SAP', 'purchase order'],
  ['salesforce', 'Salesforce', 'customer account'],
  ['nvidia', 'NVIDIA', 'GPU job'],
];

const scenarios = [
  'daily import', 'retry queue', 'weekly report', 'live dashboard', 'batch validation',
  'archive migration', 'load test', 'nightly reconciliation', 'capacity review', 'incident investigation',
];

function makeQuestion(sectionHeading, question, answer, distractors, explanation, rotation) {
  const options = [answer, ...distractors].map(String);
  if (new Set(options).size !== 4) throw new Error(`Duplicate options: ${question}`);
  const offset = rotation % 4;
  return {
    sectionHeading, question,
    options: options.slice(offset).concat(options.slice(0, offset)),
    correct_answer: 'ABCD'[(4 - offset) % 4],
    explanation, marks: 1,
  };
}

function buildPaper(context, index) {
  const n = index + 9;
  const q = (section, stem, answer, distractors, explanation, order) =>
    makeQuestion(section, `[${context}] ${stem}`, answer, distractors, explanation, index + order);
  const code = 'Programming and Algorithms';
  const data = 'SQL and Data';
  const systems = 'Systems and Testing';
  const aptitude = 'Quantitative and Logical Reasoning';
  return [
    q(code, `A zero-based loop visits indices 0, 3, 6, … smaller than ${3*n+2}. How many iterations run?`,
      n+1, [n,n+2,3*n+2], `The last index visited is ${3*n}. There are ${n+1} multiples of three from 0 through ${3*n}, including zero.`, 0),
    q(code, `A sorted list contains ${2**(index%8+4)-1} distinct keys. What is the maximum number of comparisons in binary search if each iteration compares the target with one midpoint key?`,
      index%8+4, [index%8+3,index%8+5,2**(index%8+4)-1], 'Each comparison cuts the remaining search interval roughly in half. A list of 2ᵏ − 1 keys has k midpoint levels.', 1),
    q(code, `Event IDs must be processed in reverse arrival order. Which data structure directly supports this?`,
      'Stack', ['FIFO queue','Min-heap sorted by ID','Hash set'], 'A stack is last-in, first-out. Popping returns the most recently pushed event.', 2),
    q(data, `The result of a query has ${n+6} rows and a column is NULL in ${n} of them. What does COUNT(column) return?`,
      6, [n,n+6,0], 'COUNT(column) skips NULL values. Subtract the number of NULL rows from the total.', 3),
    q(data, 'The report must include customers with no matching activity rows. With Customers on the left, which join retains all of them?',
      'LEFT JOIN', ['INNER JOIN','CROSS JOIN','INTERSECT'], 'A left join preserves left-side rows and fills unmatched right-side columns with NULL.', 4),
    q(data, 'A transfer writes a debit and a credit. Which transaction property ensures either both writes commit or both are rolled back?',
      'Atomicity', ['Durability','Read isolation','Index selectivity'], 'Atomicity treats the writes as one unit. A partial transfer cannot commit.', 5),
    q(systems, 'After a timeout, a client retries an operation. What prevents that same operation from creating a second record?',
      'Enforce a unique operation key and return the prior result for a retry', ['Increase the timeout','Remove the client cache','Randomly delay the retry'], 'A stable operation key identifies retries, and a uniqueness guarantee prevents competing copies from creating a second record.', 6),
    q(systems, `An inclusive input range runs from ${n} through ${n+40}. Which test set checks the values immediately inside and outside both boundaries?`,
      `${n-1}, ${n}, ${n+40}, ${n+41}`, [`${n}, ${n+1}, ${n+39}, ${n+40}`,`${n-2}, ${n+20}, ${n+21}, ${n+42}`,`${n+10}, ${n+15}, ${n+20}, ${n+25}`],
      'Test the valid endpoints and their immediate invalid neighbours to detect off-by-one errors.', 7),
    q(systems, 'Two tests pass separately but fail when the second runs after the first. Which check best targets the cause?',
      'Check whether the first test leaves shared state behind', ['Rename the tests','Increase the number of test assertions','Compare production and staging hostnames first'], 'Order dependence often means a test leaves data or configuration behind. Reset fixtures between tests to confirm.', 8),
    q(aptitude, `A worker processes ${12*n} records in 4 minutes at a constant rate. How many records does it process in 7 minutes?`,
      21*n, [12*n,18*n,24*n], `The rate is ${3*n} records per minute. Multiply by seven to obtain ${21*n}.`, 9),
    q(aptitude, `The error count drops from ${5*n} to ${4*n}. What is the percentage decrease?`,
      '20%', ['25%','4%','80%'], 'Divide the decrease by the original count. The decrease is one-fifth of the original, or 20%.', 10),
    q(aptitude, 'Every approved item has a verification record. Item X has no verification record. What must follow?',
      'Item X is unapproved', ['Item X is approved','All verification records belong to X','No conclusion follows'], 'Approval implies a verification record. Its absence rules out approval under the stated rule.', 11),
  ];
}

export function buildSoftwareInterviewMocks() {
  return companies.flatMap(([slug, name, domain], companyIndex) =>
    scenarios.map((scenario, mockIndex) => {
      const mock = String(mockIndex + 1).padStart(2, '0');
      const questions = buildPaper(`${name} practice · ${domain} ${scenario}`, companyIndex * scenarios.length + mockIndex);
      return {
        id: `software-interview-${slug}-${mock}`,
        type: `btech-software-interviews-${slug}`,
        title: `${name} Software Interview Practice Mock ${mock}`,
        subject: 'BTech Software Interviews',
        duration: 15,
        total_marks: questions.length,
        mock,
        access_type: mockIndex === 0 ? 'free' : 'paid',
        required_languages: ['en'],
        questions,
      };
    }));
}
