let ttlGiven = null;
let originName = null;
let zoneFileMap = new Map();

function getParamsHelper(params) {
    const port = null;
    const ipRoot = null;
    const givenZoneFile = null;

    if(params[0] == '--port') {
        port = params[1];
    }
    else {
        port = 0;
    }

    givenZoneFile = params[params.length - 1];
    ipRoot = params[params.length - 2];
    
    return { port, ipRoot, givenZoneFile };
}

function soaHelper(soaExtract) {
    const name = soaExtract.name;
    const mname = soaExtract.mname;
    const rname = soaExtract.rname;
    const minimum = Number(soaExtract.minimum);
    const serial = Number(soaExtract.serial);
    const retry = Number(soaExtract.retry);
    const refresh = Number(soaExtract.refresh);
    const expire = Number(soaExtract.expire);

    const soaObject = {
        name: name,
        type: "SOA",
        ttl: ttlGiven,
        data: 
        {
            mname: mname,
            rname: rname,
            serial: serial,
            retry: retry,
            refresh: refresh,
            expire: expire,
            minimum: minimum
        }
    }
    return soaObject;
}

function nsHelper(givenNSs) {
    let resultList = [];
    for(const eachNS in givenNSs) {
        let name = eachNS.name;
        if(name == "@") {
            name = originName;
        }
        else {
            name += "." + originName;
        }
        const NSObject = {
            name: name,
            type: "NS",
            ttl: ttlGiven,
            data: eachNS.host
        }
        resultList.push(NSObject);
    }
    return resultList;
}

function aHelper(givenAs) {
    let resultList = [];
    for(const eachA in givenAs) {
        let name = eachA.name;
        if(name == "@") {
            name = originName;
        }
        else {
            name += "." + originName;
        }
        const AObject = {
            name: name,
            type: "A",
            ttl: ttlGiven,
            data: eachA.ip
        }
        resultList.push(AObject);
    }
    return resultList;
}

function cnameHelper(givenCNames) {
    let resultList = [];
    for(const eachCName in givenCNames) {
        let name = eachCName.name;
        if(name == "@") {
            name = originName;
        }
        else {
            name += "." + originName;
        }
        let switchedName = eachCName.alias;
        if(switchedName[switchedName.length - 1] !== ".") {
            switchedName += originName;
        }
        const CNameObject = {
            name: name,
            type: "CNAME",
            ttl: ttlGiven,
            data: switchedName
        }
    }
    return resultList;
}

function mxHelper(givenMXs) {
    let resultList = [];
    for(const eachMX in givenMXs) {
        let name = eachMX.name;
        if(name == "@") {
            name = originName;
        }
        else {
            name += "." + originName;
        }
        const MXObject = {
            name: name,
            type: "MX",
            ttl: ttlGiven,
            data: 
            {
                priority: eachMX.priority,
                host: eachMX.host
            }
        }
        resultList.push(MXObject);
    }
    return resultList;
}

function txtHelper(givenTxts) {
    let resultList = [];
    for(const eachTxt in givenTxts) {
        let name = eachTxt.name;
        if(name == "@") {
            name = originName;
        }
        else {
            name += "." + originName;
        }
        const TxtObject = {
            name: name,
            type: "TXT",
            ttl: ttlGiven,
            data: Buffer(eachTxt.text)
        }
        resultList.push(TxtObject);
    }

}

async function processZoneFile(givenZoneFile) {
    const zfHelper = await import("dns-zonefile");
    const processedZF = zfHelper.parse(fs.readFileSync(givenZoneFile, "utf8"));

    const originExtract = processedZF["$origin"];
    ttlGiven = Number(processedZF["$ttl"]);
    const soaExtract = processedZF["soa"];

    const processedSoa = soaHelper(soaExtract);
    originName = processedSoa.name;

    const processedNS = nsHelper(processedZF["ns"]);

    const processedA = aHelper(processedZF["a"]);
    const processedCName = cnameHelper(processedZF["cname"]);
    const processedTxt = txtHelper(processedZF["txt"]);
    const processedMXs = mxHelper(processedZF["mx"]);

    zoneFileMap.set(processedSoa.name, processedSoa);

    for(const eachNS in processedNS) {
        zoneFileMap.set(eachNS.name, eachNS);
    }
    for(const eachA in processedA) {
        zoneFileMap.set(eachA.name, eachA);
    }
    for(const eachCName in processedCName) {
        zoneFileMap.set(eachCName.name, eachCName);
    }
    for(const eachMX in processedMXs) {
        zoneFileMap.set(eachMX.name, eachMX);
    }
    for(const eachTxt in processedTxt) {
        zoneFileMap.set(eachTxt.name, eachTxt);
    }
}


async function main() {

    const params = process.argv.slice(2);
    const { port, ipRoot, givenZoneFile } = getParamsHelper(params);

    await processZoneFile(givenZoneFile);
}

main();
