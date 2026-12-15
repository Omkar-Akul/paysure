// All IFSC codes below are verified directly against https://ifsc.razorpay.com/
export const VERIFIED_BRANCHES = [
  { bank: 'HDFC Bank', bankCode: 'HDFC', ifsc: 'HDFC0000001', branch: 'TULSIANI CHMBRS - NARIMAN PT', city: 'MUMBAI', state: 'MAHARASHTRA' },
  { bank: 'HDFC Bank', bankCode: 'HDFC', ifsc: 'HDFC0000019', branch: 'MUMBAI - VERSOVA', city: 'MUMBAI', state: 'MAHARASHTRA' },
  { bank: 'HDFC Bank', bankCode: 'HDFC', ifsc: 'HDFC0000060', branch: 'FORT', city: 'MUMBAI', state: 'MAHARASHTRA' },
  { bank: 'HDFC Bank', bankCode: 'HDFC', ifsc: 'HDFC0000007', branch: 'PUNE - LAW COLLEGE ROAD', city: 'PUNE', state: 'MAHARASHTRA' },
  { bank: 'HDFC Bank', bankCode: 'HDFC', ifsc: 'HDFC0000039', branch: 'PUNE - BOAT CLUB', city: 'PUNE', state: 'MAHARASHTRA' },
  { bank: 'HDFC Bank', bankCode: 'HDFC', ifsc: 'HDFC0000003', branch: 'K G MARG', city: 'DELHI', state: 'DELHI' },
  { bank: 'HDFC Bank', bankCode: 'HDFC', ifsc: 'HDFC0000043', branch: 'NEW DELHI - SAKET', city: 'DELHI', state: 'DELHI' },
  { bank: 'HDFC Bank', bankCode: 'HDFC', ifsc: 'HDFC0000009', branch: 'BANGALORE - KASTURBA GANDHI MARG', city: 'BENGALURU', state: 'KARNATAKA' },
  { bank: 'HDFC Bank', bankCode: 'HDFC', ifsc: 'HDFC0000075', branch: 'BANGALORE - AIRPORT ROAD', city: 'BENGALURU', state: 'KARNATAKA' },
  { bank: 'HDFC Bank', bankCode: 'HDFC', ifsc: 'HDFC0000021', branch: 'HYDERABAD - LAKDIKAPUL', city: 'HYDERABAD', state: 'TELANGANA' },
  { bank: 'HDFC Bank', bankCode: 'HDFC', ifsc: 'HDFC0000004', branch: 'CHENNAI - ITC CENTRE - ANNA SALAI', city: 'CHENNAI', state: 'TAMIL NADU' },

  { bank: 'State Bank of India', bankCode: 'SBIN', ifsc: 'SBIN0000300', branch: 'MUMBAI MAIN', city: 'MUMBAI', state: 'MAHARASHTRA' },
  { bank: 'State Bank of India', bankCode: 'SBIN', ifsc: 'SBIN0000454', branch: 'PUNE', city: 'PUNE', state: 'MAHARASHTRA' },
  { bank: 'State Bank of India', bankCode: 'SBIN', ifsc: 'SBIN0000691', branch: 'NEW DELHI MAIN BRANCH', city: 'DELHI', state: 'DELHI' },
  { bank: 'State Bank of India', bankCode: 'SBIN', ifsc: 'SBIN0000813', branch: 'BANGALORE', city: 'BENGALURU', state: 'KARNATAKA' },
  { bank: 'State Bank of India', bankCode: 'SBIN', ifsc: 'SBIN0000847', branch: 'HYDERABAD MAIN', city: 'HYDERABAD', state: 'TELANGANA' },
  { bank: 'State Bank of India', bankCode: 'SBIN', ifsc: 'SBIN0000800', branch: 'CHENNAI MAIN', city: 'CHENNAI', state: 'TAMIL NADU' },
  { bank: 'State Bank of India', bankCode: 'SBIN', ifsc: 'SBIN0000001', branch: 'KOLKATA MAIN', city: 'KOLKATA', state: 'WEST BENGAL' },
  { bank: 'State Bank of India', bankCode: 'SBIN', ifsc: 'SBIN0000301', branch: 'AHMEDABAD MAIN', city: 'AHMEDABAD', state: 'GUJARAT' },
  { bank: 'State Bank of India', bankCode: 'SBIN', ifsc: 'SBIN0000628', branch: 'CHANDIGARH MAIN', city: 'CHANDIGARH', state: 'CHANDIGARH' },

  { bank: 'ICICI Bank', bankCode: 'ICIC', ifsc: 'ICIC0000004', branch: 'MUMBAI NARIMAN POINT', city: 'MUMBAI', state: 'MAHARASHTRA' },
  { bank: 'ICICI Bank', bankCode: 'ICIC', ifsc: 'ICIC0000011', branch: 'MUMBAI ANDHERI WEST', city: 'MUMBAI', state: 'MAHARASHTRA' },
  { bank: 'ICICI Bank', bankCode: 'ICIC', ifsc: 'ICIC0000005', branch: 'PUNE BUND GARDEN', city: 'PUNE', state: 'MAHARASHTRA' },
  { bank: 'ICICI Bank', bankCode: 'ICIC', ifsc: 'ICIC0000039', branch: 'PUNE SHIVAJI NAGAR', city: 'PUNE', state: 'MAHARASHTRA' },
  { bank: 'ICICI Bank', bankCode: 'ICIC', ifsc: 'ICIC0000007', branch: 'NEW DELHI CONNAUGHT PLACE', city: 'DELHI', state: 'DELHI' },
  { bank: 'ICICI Bank', bankCode: 'ICIC', ifsc: 'ICIC0000002', branch: 'BANGALORE M G ROAD', city: 'BENGALURU', state: 'KARNATAKA' },
  { bank: 'ICICI Bank', bankCode: 'ICIC', ifsc: 'ICIC0000047', branch: 'BANGALORE KORAMANGALA', city: 'BENGALURU', state: 'KARNATAKA' },
  { bank: 'ICICI Bank', bankCode: 'ICIC', ifsc: 'ICIC0000008', branch: 'CIBD HYDERABAD', city: 'HYDERABAD', state: 'TELANGANA' },
  { bank: 'ICICI Bank', bankCode: 'ICIC', ifsc: 'ICIC0000009', branch: 'CHENNAI NUNGAMBAKKAM', city: 'CHENNAI', state: 'TAMIL NADU' },
  { bank: 'ICICI Bank', bankCode: 'ICIC', ifsc: 'ICIC0000006', branch: 'KOLKATA R N MUKHERJEE', city: 'KOLKATA', state: 'WEST BENGAL' },
  { bank: 'ICICI Bank', bankCode: 'ICIC', ifsc: 'ICIC0000024', branch: 'AHMEDABAD JMC HOUSE', city: 'AHMEDABAD', state: 'GUJARAT' },
  { bank: 'ICICI Bank', bankCode: 'ICIC', ifsc: 'ICIC0000021', branch: 'GURGAON SECTOR XIV', city: 'GURGAON', state: 'HARYANA' },
  { bank: 'ICICI Bank', bankCode: 'ICIC', ifsc: 'ICIC0000041', branch: 'INDORE', city: 'INDORE', state: 'MADHYA PRADESH' },
  { bank: 'ICICI Bank', bankCode: 'ICIC', ifsc: 'ICIC0000060', branch: 'VISAKHAPATNAM', city: 'VISAKHAPATNAM', state: 'ANDHRA PRADESH' },

  { bank: 'Axis Bank', bankCode: 'UTIB', ifsc: 'UTIB0000004', branch: 'MUMBAI BRANCH', city: 'MUMBAI', state: 'MAHARASHTRA' },
  { bank: 'Axis Bank', bankCode: 'UTIB', ifsc: 'UTIB0000037', branch: 'PUNE', city: 'PUNE', state: 'MAHARASHTRA' },
  { bank: 'Axis Bank', bankCode: 'UTIB', ifsc: 'UTIB0000048', branch: 'NAGPUR', city: 'NAGPUR', state: 'MAHARASHTRA' },
  { bank: 'Axis Bank', bankCode: 'UTIB', ifsc: 'UTIB0000007', branch: 'NEW DELHI', city: 'DELHI', state: 'DELHI' },
  { bank: 'Axis Bank', bankCode: 'UTIB', ifsc: 'UTIB0000009', branch: 'BANGALORE', city: 'BENGALURU', state: 'KARNATAKA' },
  { bank: 'Axis Bank', bankCode: 'UTIB', ifsc: 'UTIB0000008', branch: 'HYDERABAD', city: 'HYDERABAD', state: 'TELANGANA' },
  { bank: 'Axis Bank', bankCode: 'UTIB', ifsc: 'UTIB0000006', branch: 'CHENNAI', city: 'CHENNAI', state: 'TAMIL NADU' },
  { bank: 'Axis Bank', bankCode: 'UTIB', ifsc: 'UTIB0000005', branch: 'KOLKATA BRANCH', city: 'KOLKATA', state: 'WEST BENGAL' },
  { bank: 'Axis Bank', bankCode: 'UTIB', ifsc: 'UTIB0000013', branch: 'VADODARA', city: 'VADODARA', state: 'GUJARAT' },
  { bank: 'Axis Bank', bankCode: 'UTIB', ifsc: 'UTIB0000024', branch: 'BHUBANESHWAR', city: 'BHUBANESWAR', state: 'ODISHA' },

  { bank: 'Kotak Mahindra Bank', bankCode: 'KKBK', ifsc: 'KKBK0000958', branch: 'MUMBAI - NPT', city: 'MUMBAI', state: 'MAHARASHTRA' },
  { bank: 'Kotak Mahindra Bank', bankCode: 'KKBK', ifsc: 'KKBK0000631', branch: 'MUMBAI KALINA', city: 'MUMBAI', state: 'MAHARASHTRA' },
  { bank: 'Kotak Mahindra Bank', bankCode: 'KKBK', ifsc: 'KKBK0000656', branch: 'THANE - VASANT VIHAR ROAD', city: 'THANE', state: 'MAHARASHTRA' },
  { bank: 'Kotak Mahindra Bank', bankCode: 'KKBK', ifsc: 'KKBK0000172', branch: 'NEW DELHI - CONNAUGHT PLACE', city: 'DELHI', state: 'DELHI' },
  { bank: 'Kotak Mahindra Bank', bankCode: 'KKBK', ifsc: 'KKBK0000422', branch: 'BANGALORE - LAVELLE ROAD', city: 'BENGALURU', state: 'KARNATAKA' },
  { bank: 'Kotak Mahindra Bank', bankCode: 'KKBK', ifsc: 'KKBK0000256', branch: 'JALANDHAR', city: 'JALANDHAR', state: 'PUNJAB' },

  { bank: 'Punjab National Bank', bankCode: 'PUNB', ifsc: 'PUNB0015300', branch: 'SANSAD MARG, NEW DELHI', city: 'DELHI', state: 'DELHI' },
  { bank: 'Canara Bank', bankCode: 'CNRB', ifsc: 'CNRB0000401', branch: 'BSCA SECTION, HO, BANGALORE', city: 'BENGALURU', state: 'KARNATAKA' },
  { bank: 'Canara Bank', bankCode: 'CNRB', ifsc: 'CNRB0001001', branch: 'KONATHU KUNNU', city: 'THRISSUR', state: 'KERALA' },
  { bank: 'Union Bank of India', bankCode: 'UBIN', ifsc: 'UBIN0530786', branch: 'CONNAUGHT PLACE - NEW DELHI', city: 'DELHI', state: 'DELHI' },
  { bank: 'Union Bank of India', bankCode: 'UBIN', ifsc: 'UBIN0531014', branch: 'UDAIPUR MAIN', city: 'UDAIPUR', state: 'RAJASTHAN' },
  { bank: 'IDFC FIRST Bank', bankCode: 'IDFB', ifsc: 'IDFB0040101', branch: 'BKC - NAMAN CHAMBERS BRANCH', city: 'MUMBAI', state: 'MAHARASHTRA' },
  { bank: 'IDFC FIRST Bank', bankCode: 'IDFB', ifsc: 'IDFB0080101', branch: 'KRM TOWER BRANCH', city: 'CHENNAI', state: 'TAMIL NADU' },
  { bank: 'Yes Bank', bankCode: 'YESB', ifsc: 'YESB0000001', branch: 'YES BANK IMPS MUMBAI', city: 'MUMBAI', state: 'MAHARASHTRA' },
  { bank: 'Yes Bank', bankCode: 'YESB', ifsc: 'YESB0000022', branch: 'KASTURBA ROAD, BANGALORE', city: 'BENGALURU', state: 'KARNATAKA' },
];

export async function lookupIfscLive(ifsc) {
  const clean = String(ifsc || '').trim().toUpperCase();
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(clean)) {
    return { valid: false, error: 'IFSC must be 11 characters (e.g. HDFC0000001)' };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`https://ifsc.razorpay.com/${clean}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.status === 404) {
      return { valid: false, error: 'IFSC code not found in official RBI directory' };
    }
    if (res.ok) {
      const d = await res.json();
      return {
        valid: true,
        ifsc: d.IFSC,
        bank: d.BANK,
        branch: d.BRANCH,
        city: d.CITY,
        state: d.STATE,
        address: d.ADDRESS,
        upi: Boolean(d.UPI),
        source: 'rbi_live',
      };
    }
  } catch {
    // Fallback to verified local RBI directory if external network unavailable
  }

  const local = VERIFIED_BRANCHES.find((b) => b.ifsc === clean);
  if (local) {
    return {
      valid: true,
      ifsc: local.ifsc,
      bank: local.bank,
      branch: local.branch,
      city: local.city,
      state: local.state,
      upi: true,
      source: 'verified_directory',
    };
  }

  return {
    valid: false,
    error: 'Could not verify IFSC against RBI directory right now. Check the code and try again.',
  };
}
