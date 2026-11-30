/**
 * Demo Control-M XML fixtures for POC verification and automated tests (S2-42).
 * Covers:
 *  - A -> (B || C) -> D fork-join
 *  - AC-03 timed chain
 *  - Cross-midnight execution window
 *  - Missing external condition
 *  - Dependency cycle
 *  - Duplicate JOBNAME
 *  - Malformed and malicious (XXE) XML
 */

export const FORK_JOIN_XML = `<DEFTABLE>
  <TABLE DATACENTER="EM_POC" TABLE_NAME="POC_FORK_JOIN">
    <SMART_FOLDER FOLDER_NAME="EOD_FORK_JOIN">
      <JOB JOBNAME="A" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/step_a.sh" APPLICATION="EOD">
        <OUTCOND NAME="A_OK" SIGN="+" />
      </JOB>
      <JOB JOBNAME="B" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/step_b.sh" APPLICATION="EOD">
        <INCOND NAME="A_OK" AND_OR="A" />
        <OUTCOND NAME="B_OK" SIGN="+" />
      </JOB>
      <JOB JOBNAME="C" TASKTYPE="Command" NODEID="MX_APP2" CMDLINE="/opt/eod/step_c.sh" APPLICATION="EOD">
        <INCOND NAME="A_OK" AND_OR="A" />
        <OUTCOND NAME="C_OK" SIGN="+" />
      </JOB>
      <JOB JOBNAME="D" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/step_d.sh" APPLICATION="EOD">
        <INCOND NAME="B_OK" AND_OR="A" />
        <INCOND NAME="C_OK" AND_OR="A" />
      </JOB>
    </SMART_FOLDER>
  </TABLE>
</DEFTABLE>`;

export const AC03_TIMED_CHAIN_XML = `<DEFTABLE>
  <TABLE DATACENTER="EM_POC" TABLE_NAME="AC03_TIMED_CHAIN">
    <SMART_FOLDER FOLDER_NAME="AC03_TIMED_BATCH">
      <JOB JOBNAME="T1_SNAPSHOT" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/t1_snap.sh" FROM_TIME="1800" TO_TIME="1900" APPLICATION="EOD">
        <OUTCOND NAME="T1_DONE" SIGN="+" />
      </JOB>
      <JOB JOBNAME="T2_VALUATION" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/t2_val.sh" FROM_TIME="1900" TO_TIME="2030" APPLICATION="EOD">
        <INCOND NAME="T1_DONE" AND_OR="A" />
        <OUTCOND NAME="T2_DONE" SIGN="+" />
      </JOB>
      <JOB JOBNAME="T3_REPORT" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/t3_rep.sh" FROM_TIME="2030" TO_TIME="2200" APPLICATION="EOD">
        <INCOND NAME="T2_DONE" AND_OR="A" />
      </JOB>
    </SMART_FOLDER>
  </TABLE>
</DEFTABLE>`;

export const CROSS_MIDNIGHT_XML = `<DEFTABLE>
  <TABLE DATACENTER="EM_POC" TABLE_NAME="CROSS_MIDNIGHT_EOD">
    <SMART_FOLDER FOLDER_NAME="OVERNIGHT_BATCH">
      <JOB JOBNAME="NIGHT_PREP" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/night_prep.sh" FROM_TIME="2200" TO_TIME="0400" APPLICATION="EOD">
        <OUTCOND NAME="NIGHT_PREP_OK" SIGN="+" />
      </JOB>
      <JOB JOBNAME="NIGHT_SETTLE" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/night_settle.sh" FROM_TIME="0030" TO_TIME="0300" APPLICATION="EOD">
        <INCOND NAME="NIGHT_PREP_OK" AND_OR="A" />
      </JOB>
    </SMART_FOLDER>
  </TABLE>
</DEFTABLE>`;

export const MISSING_EXTERNAL_CONDITION_XML = `<DEFTABLE>
  <TABLE DATACENTER="EM_POC" TABLE_NAME="MISSING_EXT_COND">
    <SMART_FOLDER FOLDER_NAME="EXT_DEP_BATCH">
      <JOB JOBNAME="WAIT_EXT_FEED" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/consume_feed.sh" APPLICATION="EOD">
        <INCOND NAME="EXT_UPSTREAM_MARKET_READY" AND_OR="A" />
        <OUTCOND NAME="FEED_DONE" SIGN="+" />
      </JOB>
      <JOB JOBNAME="DOWNSTREAM_AGG" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/aggregate.sh" APPLICATION="EOD">
        <INCOND NAME="FEED_DONE" AND_OR="A" />
      </JOB>
    </SMART_FOLDER>
  </TABLE>
</DEFTABLE>`;

export const CYCLE_XML = `<DEFTABLE>
  <TABLE DATACENTER="EM_POC" TABLE_NAME="CYCLE_ERROR">
    <SMART_FOLDER FOLDER_NAME="CYCLE_BATCH">
      <JOB JOBNAME="CYCLE_A" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/a.sh" APPLICATION="EOD">
        <INCOND NAME="C_TO_A" AND_OR="A" />
        <OUTCOND NAME="A_TO_B" SIGN="+" />
      </JOB>
      <JOB JOBNAME="CYCLE_B" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/b.sh" APPLICATION="EOD">
        <INCOND NAME="A_TO_B" AND_OR="A" />
        <OUTCOND NAME="B_TO_C" SIGN="+" />
      </JOB>
      <JOB JOBNAME="CYCLE_C" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/c.sh" APPLICATION="EOD">
        <INCOND NAME="B_TO_C" AND_OR="A" />
        <OUTCOND NAME="C_TO_A" SIGN="+" />
      </JOB>
    </SMART_FOLDER>
  </TABLE>
</DEFTABLE>`;

export const DUPLICATE_JOBNAME_XML = `<DEFTABLE>
  <TABLE DATACENTER="EM_POC" TABLE_NAME="DUP_JOBNAME">
    <SMART_FOLDER FOLDER_NAME="DUP_BATCH">
      <JOB JOBNAME="DUP_CALC" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/calc1.sh" APPLICATION="EOD">
        <OUTCOND NAME="CALC1_OK" SIGN="+" />
      </JOB>
      <JOB JOBNAME="DUP_CALC" TASKTYPE="Command" NODEID="MX_APP1" CMDLINE="/opt/eod/calc2.sh" APPLICATION="EOD">
        <INCOND NAME="CALC1_OK" AND_OR="A" />
      </JOB>
    </SMART_FOLDER>
  </TABLE>
</DEFTABLE>`;

export const MALFORMED_XML = `<DEFTABLE><TABLE TABLE_NAME="BROKEN"><JOB JOBNAME="UNCLOSED"`;

export const MALICIOUS_XXE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE foo [
  <!ENTITY xxe SYSTEM "file:///etc/passwd">
]>
<DEFTABLE>
  <TABLE TABLE_NAME="XXE_TEST">
    <JOB JOBNAME="EXFIL" TASKTYPE="Command" CMDLINE="echo &xxe;" />
  </TABLE>
</DEFTABLE>`;

export const CONTROLM_DEMO_FIXTURES = [
  { id: 'fork-join', label: 'A → (B ‖ C) → D', xml: FORK_JOIN_XML, expectValid: true, expectUnsupported: false },
  { id: 'ac03-timed-chain', label: 'AC-03 Timed Chain', xml: AC03_TIMED_CHAIN_XML, expectValid: true, expectUnsupported: false },
  { id: 'cross-midnight', label: 'Cross-Midnight Window', xml: CROSS_MIDNIGHT_XML, expectValid: true, expectUnsupported: false },
  { id: 'missing-external-condition', label: 'Missing External Condition', xml: MISSING_EXTERNAL_CONDITION_XML, expectValid: true, expectUnsupported: false },
  { id: 'cycle', label: 'Dependency Cycle', xml: CYCLE_XML, expectValid: true, expectUnsupported: true },
  { id: 'duplicate-jobname', label: 'Duplicate JOBNAME', xml: DUPLICATE_JOBNAME_XML, expectValid: true, expectUnsupported: true },
  { id: 'malformed-xml', label: 'Malformed XML', xml: MALFORMED_XML, expectValid: false, expectUnsupported: true },
  { id: 'malicious-xxe-xml', label: 'Malicious XXE XML', xml: MALICIOUS_XXE_XML, expectValid: false, expectUnsupported: true },
];
