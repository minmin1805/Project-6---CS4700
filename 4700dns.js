const fs = require('fs');

let ttlGiven = null;
let originName = null;
let zoneFileMap = new Map();

function getParamsHelper(params) {
    let port = null;
    let ipRoot = null;
    let givenZoneFile = null;

    if(params[0] == '--port') {
        port = Number(params[1]);
    }
    else {
        port = 0;
    }

    givenZoneFile = params[params.length - 1];
    ipRoot = params[params.length - 2];
    
    return { port, ipRoot, givenZoneFile };
}

function soaHelper(soaExtract) {
    const name = originName;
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
    for(const eachNS of givenNSs) {
        let name = eachNS.name;
        if(name == "@") {
            name = originName;
        }
        else {
            name += "." + originName;
        }
        let hostName = eachNS.host;
        if(hostName[hostName.length - 1] !== ".") {
            hostName += "." + originName;
        }
        const NSObject = {
            name: name,
            type: "NS",
            ttl: ttlGiven,
            data: hostName
        }
        resultList.push(NSObject);
    }
    return resultList;
}

function aHelper(givenAs) {
    let resultList = [];
    for(const eachA of givenAs) {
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
    for(const eachCName of givenCNames) {
        let name = eachCName.name;
        if(name == "@") {
            name = originName;
        }
        else {
            name += "." + originName;
        }
        let switchedName = eachCName.alias;
        if(switchedName[switchedName.length - 1] !== ".") {
            switchedName += "." + originName;
        }
        const CNameObject = {
            name: name,
            type: "CNAME",
            ttl: ttlGiven,
            data: switchedName
        }
        resultList.push(CNameObject);
    }
    return resultList;
}

function mxHelper(givenMXs) {
    let resultList = [];
    for(const eachMX of givenMXs) {
        let name = eachMX.name;
        if(name == "@") {
            name = originName;
        }
        else {
            name += "." + originName;
        }
        let hostName = eachMX.host;
        if(hostName[hostName.length - 1] !== ".") {
            hostName += "." + originName;
        }
        const MXObject = {
            name: name,
            type: "MX",
            ttl: ttlGiven,
            data: 
            {
                preference: eachMX.preference,
                exchange: hostName
            }
        }
        resultList.push(MXObject);
    }
    return resultList;
}

function txtHelper(givenTxts) {
    let resultList = [];
    for(const eachTxt of givenTxts) {
        let name = eachTxt.name;
        if(name == "@") {
            name = originName;
        }
        else {
            name += "." + originName;
        }
        
        const text = eachTxt.txt.slice(1, eachTxt.txt.length - 1);
        const TxtObject = {
            name: name,
            type: "TXT",
            ttl: ttlGiven,
            data: Buffer.from(text)
        }
        resultList.push(TxtObject);
    }
    return resultList;
}


function addToMapHelper(record) {
    const key = record.name + "|" + record.type;
    if(!zoneFileMap.has(key)) {
        zoneFileMap.set(key, []);
    }
    zoneFileMap.get(key).push(record);
}

async function processZoneFile(givenZoneFile) {
    const zfHelper = await import("dns-zonefile");
    const processedZF = zfHelper.parse(fs.readFileSync(givenZoneFile, "utf8"));

    const originExtract = processedZF["$origin"];
    ttlGiven = Number(processedZF["$ttl"]);
    const soaExtract = processedZF["soa"];

    //the origin is the full name of the zone, like "example.com." (the soa name is just "@")
    originName = originExtract;

    const processedSoa = soaHelper(soaExtract);

    const processedNS = nsHelper(processedZF["ns"]);

    const processedA = aHelper(processedZF["a"]);
    const processedCName = cnameHelper(processedZF["cname"]);
    const processedTxt = txtHelper(processedZF["txt"]);
    const processedMXs = mxHelper(processedZF["mx"]);

    addToMapHelper(processedSoa);

    for(const eachNS of processedNS) {
        addToMapHelper(eachNS);
    }
    for(const eachA of processedA) {
        addToMapHelper(eachA);
    }
    for(const eachCName of processedCName) {
        addToMapHelper(eachCName);
    }
    for(const eachMX of processedMXs) {
        addToMapHelper(eachMX);
    }
    for(const eachTxt of processedTxt) {
        addToMapHelper(eachTxt);
    }
}


async function main() {

    const params = process.argv.slice(2);
    const { port, ipRoot, givenZoneFile } = getParamsHelper(params);

    await processZoneFile(givenZoneFile);
}

main();
